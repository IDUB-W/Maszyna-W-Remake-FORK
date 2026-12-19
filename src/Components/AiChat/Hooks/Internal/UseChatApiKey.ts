import { useI18n } from '@/I18n/Hooks/UseI18n';
import type { FormEvent } from 'react';
import { useEffect } from 'react';
import { USE_LOCAL_MODEL } from '../../ChatConfig';
import { persistApiConsent, persistApiKey } from '../../Storage/ChatStorage';
import type { ChatSessionStore } from './UseChatState';

/** Manages API-key editing, consent verification, storage, and the key dialog's visibility. */
export const useChatApiKey = (visible: boolean, { state, latest, patch }: ChatSessionStore) => {
  const { t } = useI18n();

  const isLocalMode = USE_LOCAL_MODEL && (state.mode === 'local');
  const hasApiKey = Boolean(state.apiKey.trim());
  const needsApiConsent = !isLocalMode && !state.apiConsentAccepted;
  const showApiKeyGate = !isLocalMode && (!hasApiKey || needsApiConsent || state.showApiKeyModal);

  useEffect(() => {
    if (!visible) {
      patch({
        showApiKeyModal: false,
        showApiKeyValue: false,
        apiKeyError: '',
        apiKeyDraft: latest.current.apiKey,
        apiConsentTermsDraft: latest.current.apiConsentAccepted,
        apiConsentDataDraft: latest.current.apiConsentAccepted,
      });
    }
  }, [visible, latest, patch]);

  const openApiKeyModal = () => {
    patch({
      showApiKeyModal: true,
      apiKeyDraft: latest.current.apiKey,
      apiKeyError: '',
      showApiKeyValue: false,
      apiConsentTermsDraft: latest.current.apiConsentAccepted,
      apiConsentDataDraft: latest.current.apiConsentAccepted,
    });
  };

  const closeApiKeyModal = () => {
    if (!latest.current.apiKey.trim() || !latest.current.apiConsentAccepted) {
      return;
    }

    patch({
      showApiKeyModal: false,
      apiKeyDraft: latest.current.apiKey,
      apiKeyError: '',
      showApiKeyValue: false,
      apiConsentTermsDraft: latest.current.apiConsentAccepted,
      apiConsentDataDraft: latest.current.apiConsentAccepted,
    });
  };

  const toggleConsentTerms = () => {
    patch((previous) => ({
      apiConsentTermsDraft: !previous.apiConsentTermsDraft,
      apiKeyError: '',
    }));
  };

  const toggleConsentData = () => {
    patch((previous) => ({
      apiConsentDataDraft: !previous.apiConsentDataDraft,
      apiKeyError: '',
    }));
  };

  const saveApiKey = (event: FormEvent<HTMLFormElement>): boolean => {
    event.preventDefault();

    const key = latest.current.apiKeyDraft.trim();
    if (!key) {
      patch({ apiKeyError: t('aiChat.apiKey.missingError') });
      return false;
    }

    if (!latest.current.apiConsentTermsDraft || !latest.current.apiConsentDataDraft) {
      patch({ apiKeyError: 'Zaznacz obie wymagane zgody, aby zapisać klucz.' });
      return false;
    }

    patch({
      apiKey: key,
      apiKeyDraft: key,
      apiKeyError: '',
      apiConsentAccepted: true,
      apiConsentTermsDraft: true,
      apiConsentDataDraft: true,
      generalError: '',
      showApiKeyModal: false,
      showApiKeyValue: false,
    });

    persistApiKey(key);
    persistApiConsent(true);
    return true;
  };

  const clearApiKey = () => {
    patch({
      apiKey: '',
      apiKeyDraft: '',
      apiKeyError: '',
      apiConsentAccepted: false,
      apiConsentTermsDraft: false,
      apiConsentDataDraft: false,
      generalError: '',
      showApiKeyModal: false,
      showApiKeyValue: false,
    });

    persistApiKey('');
    persistApiConsent(false);
  };

  return {
    isLocalMode,
    hasApiKey,
    needsApiConsent,
    showApiKeyGate,
    openApiKeyModal,
    closeApiKeyModal,
    toggleConsentTerms,
    toggleConsentData,
    saveApiKey,
    clearApiKey,
  };
};