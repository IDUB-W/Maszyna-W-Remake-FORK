import { ApiState, type AiMode } from '@/Components/AiChat/Types/Chat';
import type { ChatWorkerRequest } from '@/Components/AiChat/Types/WorkerProtocol';
import { USE_LOCAL_MODEL } from '../ChatConfig';
import { isCheckingModel } from '../Helpers/ChatRequests';
import { persistAiMode } from '../Storage/ChatStorage';
import { useChatApiKey } from './Internal/UseChatApiKey';
import { useChatPersistence } from './Internal/UseChatPersistence';
import { useChatReplies } from './Internal/UseChatReplies';
import { useChatRequests } from './Internal/UseChatRequests';
import { useChatState } from './Internal/UseChatState';

/**
 * Composes session state, saved history, AI mode, API-key settings, worker replies and request actions.
 * Exposes a single interface to the chat UI and disables input while busy or awaiting an API key.
 */
export const useChatSession = (visible: boolean) => {
  const store = useChatState();
  useChatPersistence(store);
  const apiKey = useChatApiKey(visible, store);
  const replies = useChatReplies(store);
  const requests = useChatRequests(store, replies, apiKey.openApiKeyModal);

  const { state, latest, runtime, patch, stopAnimation } = store;

  const setMode = (nextMode: AiMode) => {
    if (!USE_LOCAL_MODEL || latest.current.mode === nextMode) {
      return;
    }

    const pendingMessageId = latest.current.currentAiMessageId;
    runtime.current.requestToken += 1;
    runtime.current.healthController?.abort();
    runtime.current.healthController = null;

    if (pendingMessageId) {
      runtime.current.worker?.postMessage({ type: 'cancel', messageId: pendingMessageId } satisfies ChatWorkerRequest);
      replies.finishApiNotification(pendingMessageId, false);
    }

    stopAnimation();
    runtime.current.worker?.terminate();
    runtime.current.worker = null;
    runtime.current.workerMode = null;

    patch((previous) => ({
      mode: nextMode,
      currentAiMessageId: null,
      apiState: ApiState.IDLE,
      generalError: '',
      apiKeyError: '',
      apiConsentTermsDraft: previous.apiConsentAccepted,
      apiConsentDataDraft: previous.apiConsentAccepted,
      showApiKeyModal: false,
      showApiKeyValue: false,
      apiKeyDraft: previous.apiKey,
      messages: pendingMessageId
        ? previous.messages.filter((message) => message.id !== pendingMessageId)
        : previous.messages,
    }));

    persistAiMode(nextMode);
  };

  const isBusy = state.currentAiMessageId !== null || isCheckingModel(state.apiState);
  const inputDisabled = isBusy || apiKey.showApiKeyGate;

  return { state, patch, ...apiKey, ...requests, setMode, inputDisabled };
};

export type ChatSession = ReturnType<typeof useChatSession>;