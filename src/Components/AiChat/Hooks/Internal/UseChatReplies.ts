import { Capacitor } from '@capacitor/core';
import { useI18n } from '@/I18n/Hooks/UseI18n';
import { NativeAssistantService } from '@/Shared/Native/NativeAssistantService';
import type { AiMode, ChatState } from '@/Components/AiChat/Types/Chat';
import type { StreamChunk } from '@/Components/AiChat/Types/WorkerProtocol';
import { useRef } from 'react';
import type { ChatSessionStore } from './UseChatState';
import { API_PROVIDER, USE_LOCAL_MODEL } from '../../ChatConfig';
import { DirectGeminiWorker } from '../../Worker/DirectGeminiWorker';
import { LocalChatWorker } from '../../LocalRag/LocalChatWorker';

const ANIMATION_CHUNK_SIZE = 50;
const ANIMATION_INTERVAL_MS = 30;

/** Creates the worker and handles reply text, animations, completion, and worker failures. */
export const useChatReplies = ({ latest, runtime, patch, stopAnimation }: ChatSessionStore) => {
  const { t } = useI18n();

  const callbacks = useRef({ t });
  callbacks.current = { t };

  const apiNotificationId = useRef<string | null>(null);

  const startApiNotification = (messageId: string) => {
    if (!Capacitor.isNativePlatform()) {
      return;
    }

    apiNotificationId.current = messageId;
    void NativeAssistantService.showGenerating().catch(() => {});
  };

  const finishApiNotification = (messageId: string | null | undefined, replyReady: boolean) => {
    if (!Capacitor.isNativePlatform() || !apiNotificationId.current) {
      return;
    }

    if (messageId && apiNotificationId.current !== messageId) {
      return;
    }

    apiNotificationId.current = null;
    void (replyReady ? NativeAssistantService.finishWithReplyReady() : NativeAssistantService.stop()).catch(() => {});
  };

  const updateMessage = (id: string, text: string, sources?: string[]) =>
    patch((previous) => ({
      messages: previous.messages.map((message) =>
        message.id === id
          ? { ...message, text, ...(sources !== undefined ? { sources } : {}) }
          : message,
      ),
    }));

  const finalizeMessage = (id: string, cancelled = false) => {
    stopAnimation(id);
    if (cancelled) {
      finishApiNotification(id, false);
    }

    const update: Partial<ChatState> = {};

    if (latest.current.currentAiMessageId === id) {
      update.currentAiMessageId = null;
    }

    if (cancelled) {
      update.messages = latest.current.messages.filter((message) => message.id !== id);
    }

    patch(update);
  };

  // Completed, long replies are revealed in chunks; streaming replies render immediately.
  const animateReply = (messageId: string, text: string, sources?: string[]) => {
    stopAnimation();
    let visibleCharacters = ANIMATION_CHUNK_SIZE;
    updateMessage(messageId, text.slice(0, visibleCharacters), sources);

    const revealNextChunk = () => {
      visibleCharacters += ANIMATION_CHUNK_SIZE;
      updateMessage(messageId, text.slice(0, visibleCharacters));

      if (visibleCharacters >= text.length) {
        finalizeMessage(messageId);
      }
    };

    const timer = setInterval(revealNextChunk, ANIMATION_INTERVAL_MS);
    runtime.current.animation = { messageId, timer };
  };

  const receiveWorkerMessage = (event: MessageEvent<StreamChunk>) => {
    if (!runtime.current.alive) {
      return;
    }

    const { messageId, text, sources, done, error, errorKey, errorDetail, cancelled, streaming } = event.data || {};
    const belongsToConversation = latest.current.messages.some((message) => message.id === messageId);

    if (!messageId || !belongsToConversation) {
      return;
    }

    if (error || errorKey) {
      stopAnimation(messageId);
      finishApiNotification(messageId, false);

      const errorText = errorKey ? callbacks.current.t(errorKey, { message: errorDetail || '' }).trim() : error || '';
      updateMessage(messageId, errorText);

      if (done) {
        finalizeMessage(messageId);
      }

      return;
    }

    if (cancelled) {
      finalizeMessage(messageId, true);
      return;
    }

    if (typeof text === 'string') {
      stopAnimation(messageId);

      if (done) {
        finishApiNotification(messageId, true);
      }

      const shouldRenderImmediately = streaming || !done || text.length <= ANIMATION_CHUNK_SIZE;

      if (shouldRenderImmediately) {
        updateMessage(messageId, text, sources);

        if (done) {
          finalizeMessage(messageId);
        }
      } else {
        animateReply(messageId, text, sources);
      }
    } else if (done) {
      if (sources !== undefined) {
        patch((previous) => ({
          messages: previous.messages.map((message) =>
            message.id === messageId ? { ...message, sources } : message,
          ),
        }));
      }
      finishApiNotification(messageId, true);
      finalizeMessage(messageId);
    }
  };

  const ensureWorker = (
    mode: AiMode = USE_LOCAL_MODEL && latest.current.mode === 'local' ? 'local' : 'api'
  ) => {
    const targetMode: AiMode = USE_LOCAL_MODEL && mode === 'local' ? 'local' : 'api';

    if (runtime.current.worker && runtime.current.workerMode !== targetMode) {
      runtime.current.worker.terminate();
      runtime.current.worker = null;
      runtime.current.workerMode = null;
    }

    if (!runtime.current.worker && API_PROVIDER === 'gemini-direct' && targetMode !== 'local') {
      runtime.current.worker = new DirectGeminiWorker(receiveWorkerMessage);
      runtime.current.workerMode = 'api';
    }

    if (!runtime.current.worker && targetMode === 'local') {
      runtime.current.worker = new LocalChatWorker(receiveWorkerMessage);
      runtime.current.workerMode = 'local';
    }

    if (!runtime.current.worker) {
      const worker = new Worker(new URL('../../Worker/ChatWorker.ts', import.meta.url), { type: 'module' });

      worker.addEventListener('message', receiveWorkerMessage);
      worker.addEventListener('error', (event) => {
        worker.terminate();

        if (runtime.current.worker === worker) {
          runtime.current.worker = null;
          runtime.current.workerMode = null;
        }

        const id = latest.current.currentAiMessageId;

        if (id) {
          finishApiNotification(id, false);
          updateMessage(id, callbacks.current.t('aiChat.fetchFailed', { message: event.message || '' }));
          finalizeMessage(id);
        }
      });

      runtime.current.worker = worker;
      runtime.current.workerMode = 'api';
    }

    return runtime.current.worker;
  };

  return {
    ensureWorker,
    finalizeMessage,
    startApiNotification,
    finishApiNotification,
  };
};

export type ChatReplies = ReturnType<typeof useChatReplies>;