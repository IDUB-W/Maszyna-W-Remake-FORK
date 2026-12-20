import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { GEMINI_MODEL } from '../ChatConfig';
import type { ChatWorkerLike } from '../LocalRag/LocalChatWorker';
import type { ChatWorkerRequest, StartChatRequest, StreamChunk } from '../Types/WorkerProtocol';
import { buildRagPrompt, formatRagSources, loadRagIndex } from '../LocalRag/RagSearch';

interface GeminiPart {
  text: string;
}

interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

interface GeminiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: unknown }>;
    };
    finishReason?: string;
  }>;
}

const mapHttpError = (status: number): string => {
  switch (status) {
    case 401:
      return 'HTTP 401: Nieprawidłowy klucz API lub klucz nie jest jeszcze aktywny (nowy klucz może aktywować się do minuty).';
    case 403:
      return 'HTTP 403: Brak uprawnień dla tego klucza (sprawdź ograniczenia klucza, region i włączone rozliczenie Paid Tier).';
    case 429:
      return 'HTTP 429: Przekroczono limit zapytań lub środków dla tego klucza API.';
    default:
      return `HTTP ${status}`;
  }
};

const NO_CONTEXT_ANSWER = 'Nie znalazłem tej informacji w podanych materiałach.';

const buildSearchQuery = (history: unknown, query: string): string => {
  if (!Array.isArray(history)) return query;
  const recentUserTexts = history
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object' && ((item as { role?: unknown; sender?: unknown }).role === 'user' || (item as { role?: unknown; sender?: unknown }).sender === 'user'))
    .map((item) => (typeof item.text === 'string' ? item.text : typeof item.message === 'string' ? item.message : '').trim())
    .filter(Boolean)
    .slice(-2);

  return recentUserTexts.length ? `${recentUserTexts.join(' ')} ${query}` : query;
};

/** Converts chat history defensively into Gemini contents format without relying on one exact DTO shape. */
const buildContents = (history: unknown, query: string): GeminiContent[] => {
  const contents: GeminiContent[] = [];

  if (Array.isArray(history)) {
    for (const item of history) {
      if (!item || typeof item !== 'object') {
        continue;
      }

      const entry = item as Record<string, unknown>;
      const rawRole = entry.role ?? entry.sender;
      const role: 'user' | 'model' = rawRole === 'assistant' || rawRole === 'model' ? 'model' : 'user';

      let text = '';
      if (typeof entry.text === 'string') {
        text = entry.text;
      } else if (typeof entry.message === 'string') {
        text = entry.message;
      } else if (typeof entry.content === 'string') {
        text = entry.content;
      } else if (Array.isArray(entry.parts)) {
        text = entry.parts
          .map((part) => (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string'
            ? (part as { text: string }).text
            : ''))
          .join('');
      }

      if (text.trim()) {
        contents.push({ role, parts: [{ text }] });
      }
    }
  }

  // Always end with the current user turn (required by Gemini 3.5 Flash-Lite).
  contents.push({ role: 'user', parts: [{ text: query }] });
  return contents;
};

const extractReplyText = (data: unknown): string => {
  if (!data || typeof data !== 'object') {
    return '';
  }

  const candidate = (data as GeminiResponse).candidates?.[0];
  const parts = candidate?.content?.parts;
  if (!Array.isArray(parts)) {
    return '';
  }

  return parts
    .map((part) => (typeof part?.text === 'string' ? part.text : ''))
    .join('')
    .trim();
};

/**
- Direct client-side Gemini REST adapter running on the main thread
- so native CapacitorHttp can bypass WebView CORS restrictions.
 */
export class DirectGeminiWorker implements ChatWorkerLike {
  private activeMessageId: string | null = null;
  private abortController: AbortController | null = null;
  private terminated = false;

  constructor(private readonly onMessage: (event: MessageEvent<StreamChunk>) => void) {}

  postMessage(message: ChatWorkerRequest): void {
    if (message.type === 'start') {
      void this.answer(message);
    } else if (message.type === 'cancel' && message.messageId === this.activeMessageId) {
      this.activeMessageId = null;
      this.abortController?.abort();
      this.abortController = null;
      this.publish({ messageId: message.messageId, cancelled: true, done: true });
    }
  }

  terminate(): void {
    this.terminated = true;
    this.abortController?.abort();
    this.abortController = null;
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

  private async answer({ messageId, query, history, apiKey }: StartChatRequest): Promise<void> {
    const trimmedKey = typeof apiKey === 'string' ? apiKey.trim() : '';
    if (!trimmedKey) {
      this.publish({ messageId, errorKey: 'aiChat.apiKey.missingError', done: true });
      return;
    }

    this.abortController?.abort();
    const controller = new AbortController();
    this.abortController = controller;
    this.activeMessageId = messageId;

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent`;
    const headers = {
      'Content-Type': 'application/json',
      'x-goog-api-key': trimmedKey,
    };

    try {
      let status: number;
      let parsed: unknown;

      const index = await loadRagIndex();
      if (!this.isActive(messageId)) return;
      const hits = index.search(buildSearchQuery(history, query));
      if (!hits.length) {
        this.publish({ messageId, text: NO_CONTEXT_ANSWER, done: true });
        return;
      }
      const payload = { contents: buildContents(history, buildRagPrompt(query, hits)) };

      if (Capacitor.isNativePlatform()) {
        // Native HTTP avoids WebView CORS; cancelling ignores the late response.
        const response = await CapacitorHttp.post({ url, headers, data: payload });
        status = response.status;
        if (status < 200 || status >= 300) {
          throw new Error(mapHttpError(status));
        }
        parsed = typeof response.data === 'string' ? JSON.parse(response.data) : response.data;
      } else {
        const response = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
        status = response.status;
        if (!response.ok) {
          // Do not read or echo error bodies to avoid leaking submitted credentials.
          await response.body?.cancel().catch(() => {});
          throw new Error(mapHttpError(status));
        }
        parsed = await response.json();
      }

      if (!this.isActive(messageId)) {
        return;
      }

      const text = extractReplyText(parsed);
      if (!text) {
        throw new Error('Model nie zwrócił treści odpowiedzi (odpowiedź pusta lub zablokowana).');
      }

      const normalized = text.trim().replace(/\.$/, '');
      const isNoContext = normalized === NO_CONTEXT_ANSWER.replace(/\.$/, '');
      const sources = formatRagSources(hits).map((source) => `- ${source}`).join('\n');

      this.publish({
        messageId,
        text: !isNoContext && sources ? `${text}\n\nŹródła:\n${sources}` : text,
        streaming: false,
        done: true,
      });
    } catch (error) {
      if (!this.isActive(messageId) || controller.signal.aborted) {
        return;
      }

      const errorDetail = error instanceof Error ? error.message : String(error);
      this.publish({ messageId, errorKey: 'aiChat.fetchFailed', errorDetail, done: true });
    } finally {
      if (this.activeMessageId === messageId) {
        this.activeMessageId = null;
      }
      if (this.abortController === controller) {
        this.abortController = null;
      }
    }
  }
}