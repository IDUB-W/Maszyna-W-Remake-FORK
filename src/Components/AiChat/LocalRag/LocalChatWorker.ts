import type { PluginListenerHandle } from '@capacitor/core';
import { NativeLocalLlm } from '@/Shared/Native/NativeLocalLlm';
import type { ChatWorkerRequest, StartChatRequest, StreamChunk } from '../Types/WorkerProtocol';
import { buildRagPrompt, focusFragment, formatRagSources, loadRagIndex, tokenize } from './RagSearch';

/** What the chat hooks need from a worker; both the Web Worker and this class provide it. */
export interface ChatWorkerLike {
  postMessage(message: ChatWorkerRequest): void;
  terminate(): void;
}

const NO_CONTEXT_ANSWER = 'Nie znalazłem tej informacji w podanych materiałach.';

const FOLLOW_UP_PATTERN =
  /^(a\b|i\b|to\b|czy to|dlaczego|jak to|wytłumacz|wyjaśnij|opisz dokładniej|linijka po linijce|więcej)/i;

/** Appends the previous user message to the RAG search query only for follow-up questions. */
const buildSearchQuery = (history: unknown, query: string): string => {
  const trimmed = query.trim();
  if (!trimmed || !Array.isArray(history)) {
    return query;
  }

  const isFollowUp = trimmed.split(/\s+/).length <= 3 || FOLLOW_UP_PATTERN.test(trimmed);
  if (!isFollowUp) {
    return query;
  }

  const previousUserText = history
    .filter(
      (item): item is Record<string, unknown> =>
        !!item &&
        typeof item === 'object' &&
        ((item as { role?: unknown; sender?: unknown }).role === 'user' ||
          (item as { role?: unknown; sender?: unknown }).sender === 'user'),
    )
    .map((item) =>
      (typeof item.text === 'string' ? item.text : typeof item.message === 'string' ? item.message : '').trim(),
    )
    .filter(Boolean)
    .slice(-1);

  return previousUserText.length ? `${previousUserText.join(' ')} ${query}` : query;
};

/** Removes Qwen reasoning blocks, including one that is still open while streaming. */
const stripThinking = (text: string) => text.replace(/<think>[\s\S]*?(<\/think>|$)/g, '').trimStart();

// A short pattern repeated many times at the end, e.g. "A, S, A, S, A, S, ...".
const REPETITION_TAIL = /([\s\S]{1,40}?)\1{5,}$/;

/** Returns the text without the repeated tail, or null when the model is not looping. */
export const cutRepetition = (text: string): string | null => {
  const match = REPETITION_TAIL.exec(text);
  if (!match || match[0].length < 30) {
    return null;
  }
  // Keep the text up to the first repetition and close it with an ellipsis.
  return `${text.slice(0, match.index + match[1].length).replace(/[\s,;:]+$/, '')}…`;
};

/**
 * Mobile replacement for ChatWorker: answers from the bundled materials (RAG)
 * with Qwen running on the phone. Emits the same StreamChunk messages as the
 * Web Worker, so the rest of the chat UI stays unchanged.
 */
export class LocalChatWorker implements ChatWorkerLike {
  private activeMessageId: string | null = null;
  private terminated = false;

  constructor(private readonly onMessage: (event: MessageEvent<StreamChunk>) => void) {}

  postMessage(message: ChatWorkerRequest): void {
    if (message.type === 'start') {
      void this.answer(message);
    } else if (message.type === 'cancel' && message.messageId === this.activeMessageId) {
      this.activeMessageId = null;
      void NativeLocalLlm.cancel();
      this.publish({ messageId: message.messageId, cancelled: true, done: true });
    }
  }

  terminate(): void {
    this.terminated = true;
    if (this.activeMessageId) {
      void NativeLocalLlm.cancel();
    }
    this.activeMessageId = null;
  }

  private publish(chunk: StreamChunk) {
    if (!this.terminated) {
      this.onMessage({ data: chunk } as MessageEvent<StreamChunk>);
    }
  }

  private isActive(messageId: string) {
    return !this.terminated && this.activeMessageId === messageId;
  }

  private async answer({ messageId, query, history }: StartChatRequest) {
    this.activeMessageId = messageId;
    let tokenListener: PluginListenerHandle | null = null;

    try {
      const index = await loadRagIndex();

      const searchQuery = buildSearchQuery(history, query);
      const hits = index.search(searchQuery);

      console.log('[RAG_DEBUG_QUERY]', JSON.stringify({
        query,
        searchQuery,
        tokens: [...new Set(tokenize(searchQuery))],
        hitsCount: hits.length,
      }));
      hits.forEach((hit, i) => {
        console.log(`[RAG_DEBUG_HIT_${i}]`, JSON.stringify({
          id: hit.chunk.id,
          source: hit.chunk.source,
          page: hit.chunk.page,
          score: Number(hit.score.toFixed(2)),
          fragment: focusFragment(hit.chunk.text, query),
        }));
      });

      if (!hits.length) {
        this.publish({ messageId, text: NO_CONTEXT_ANSWER, done: true });
        return;
      }

      let streamed = '';
      let loopCut: string | null = null;

      tokenListener = await NativeLocalLlm.addListener('token', ({ text }) => {
        if (!this.isActive(messageId) || loopCut !== null) {
          return;
        }
        streamed += text;
        const visible = stripThinking(streamed);

        // Small models sometimes get stuck repeating; stop early instead of waiting for the token limit.
        loopCut = cutRepetition(visible);
        if (loopCut !== null) {
          void NativeLocalLlm.cancel();
          this.publish({ messageId, text: loopCut, streaming: true });
          return;
        }

        if (visible) {
          this.publish({ messageId, text: visible, streaming: true });
        }
      });

      let generated: string;
      try {
        const ragPrompt = buildRagPrompt(query, hits);
        console.log('[RAG_DEBUG_PROMPT_LEN]', ragPrompt.length);
        generated = (await NativeLocalLlm.generate({ prompt: ragPrompt })).text;
        console.log('[RAG_DEBUG_RAW_OUTPUT]', generated);
      } catch (error) {
        // Cancelling because of a loop may end the native call with an error; the cut text is still the answer.
        if (loopCut === null) {
          throw error;
        }
        generated = loopCut;
      }

      if (!this.isActive(messageId)) {
        return;
      }

      const answer = (loopCut ?? stripThinking(generated)).trim() || NO_CONTEXT_ANSWER;
      const isNoContext = answer.replace(/\.$/, '') === NO_CONTEXT_ANSWER.replace(/\.$/, '');
      const sources = isNoContext ? [] : formatRagSources(hits);

      this.publish({
        messageId,
        text: answer,
        ...(sources.length ? { sources } : {}),
        streaming: true,
        done: true,
      });
    } catch (error) {
      if (!this.isActive(messageId)) {
        return;
      }

      const detail = error instanceof Error ? error.message : String(error);
      const errorKey = detail.startsWith('MODEL_MISSING') ? 'aiChat.local.modelMissing' : 'aiChat.local.failed';
      this.publish({ messageId, errorKey, errorDetail: detail.replace(/^MODEL_MISSING:\s*/, ''), done: true });
    } finally {
      await tokenListener?.remove();
      if (this.activeMessageId === messageId) {
        this.activeMessageId = null;
      }
    }
  }
}