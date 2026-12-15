import type { PluginListenerHandle } from '@capacitor/core';
import { NativeLocalLlm } from '@/Shared/Native/NativeLocalLlm';
import type { ChatWorkerRequest, StartChatRequest, StreamChunk } from '../Types/WorkerProtocol';
import { buildRagPrompt, formatRagSources, loadRagIndex } from './RagSearch';

/** What the chat hooks need from a worker; both the Web Worker and this class provide it. */
export interface ChatWorkerLike {
  postMessage(message: ChatWorkerRequest): void;
  terminate(): void;
}

const NO_CONTEXT_ANSWER = 'Nie znalazłem tej informacji w podanych materiałach.';

/** Removes Qwen reasoning blocks, including one that is still open while streaming. */
const stripThinking = (text: string) => text.replace(/<think>[\s\S]*?(<\/think>|$)/g, '').trimStart();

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

  private async answer({ messageId, query }: StartChatRequest) {
    this.activeMessageId = messageId;
    let tokenListener: PluginListenerHandle | null = null;

    try {
      const index = await loadRagIndex();
      const hits = index.search(query);

      if (!hits.length) {
        this.publish({ messageId, text: NO_CONTEXT_ANSWER, done: true });
        return;
      }

      let streamed = '';
      tokenListener = await NativeLocalLlm.addListener('token', ({ text }) => {
        if (!this.isActive(messageId)) {
          return;
        }
        streamed += text;
        const visible = stripThinking(streamed);
        if (visible) {
          this.publish({ messageId, text: visible, streaming: true });
        }
      });

      const result = await NativeLocalLlm.generate({ prompt: buildRagPrompt(query, hits) });

      if (!this.isActive(messageId)) {
        return;
      }

      const answer = stripThinking(result.text).trim() || NO_CONTEXT_ANSWER;
      const sources = formatRagSources(hits)
        .map((source) => `- ${source}`)
        .join('\n');

      this.publish({ messageId, text: `${answer}\n\nŹródła:\n${sources}`, streaming: true, done: true });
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
