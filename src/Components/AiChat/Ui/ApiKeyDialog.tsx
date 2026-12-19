import { useI18n } from '@/I18n/Hooks/UseI18n';
import type { ChangeEvent, MouseEvent } from 'react';
import type { ApiKeyDialogProps } from '../Types/Props';

const ApiKeyDialog = ({
  apiKeyDraft,
  apiKeyError,
  showApiKeyValue,
  updateApiKeyDraft,
  toggleKeyVisibility,
  hasApiKey,
  closeApiKeyModal,
  saveApiKey,
  clearApiKey,
  consentTermsAccepted,
  consentDataAccepted,
  toggleConsentTerms,
  toggleConsentData,
  inputRef,
}: ApiKeyDialogProps) => {
  const { t } = useI18n();
  const hasError = Boolean(apiKeyError);
  const canSave = Boolean(apiKeyDraft.trim()) && consentTermsAccepted && consentDataAccepted;

  const closeBackdrop = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) {
      closeApiKeyModal();
    }
  };

  const updateDraft = (event: ChangeEvent<HTMLInputElement>) => {
    updateApiKeyDraft(event.target.value);
  };

  return (
    <div className="apiKeyGate" onClick={closeBackdrop}>
      <form className="apiKeyCard" onSubmit={saveApiKey}>
        <p className="apiKeyEyebrow">{t('aiChat.apiKey.eyebrow')}</p>
        <h2>{t(hasApiKey ? 'aiChat.apiKey.editTitle' : 'aiChat.apiKey.title')}</h2>
        <p className="apiKeyDescription">{t(hasApiKey ? 'aiChat.apiKey.editDescription' : 'aiChat.apiKey.description')}</p>
        <label className="apiKeyLabel" htmlFor="ai-chat-api-key">
          {t('aiChat.apiKey.label')}
        </label>
        <div className="apiKeyField">
          <input
            ref={inputRef}
            id="ai-chat-api-key"
            value={apiKeyDraft}
            onChange={updateDraft}
            type={showApiKeyValue ? 'text' : 'password'}
            placeholder={t('aiChat.apiKey.placeholder')}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={hasError}
            aria-describedby={hasError ? 'ai-chat-api-key-error' : undefined}
          />
          <button className="apiKeyToggle" type="button" onClick={toggleKeyVisibility}>
            {t(showApiKeyValue ? 'aiChat.apiKey.hide' : 'aiChat.apiKey.show')}
          </button>
        </div>
        <p className="apiKeyHint">{t('aiChat.apiKey.hint')}</p>
        <div className="apiKeyNotice">
          <p className="apiKeyNoticeTitle">{t('aiChat.apiKey.noticeTitle')}</p>
          <ul className="apiKeyNoticeList">
            {['noticeRateLimits', 'noticeStorage', 'noticeShare'].map((key) => (
              <li key={key}>{t(`aiChat.apiKey.${key}`)}</li>
            ))}
          </ul>
        </div>
        <div className="apiConsentBox">
          <label className="apiConsentLabel">
            <input type="checkbox" checked={consentTermsAccepted} onChange={toggleConsentTerms} />
            <span>
              Mam ukończone 18 lat i używam własnego klucza z konta spełniającego warunki Google (w EOG/Polsce: Paid Tier z włączonym rozliczeniem, użytek zawodowy/biznesowy).
            </span>
          </label>
          <label className="apiConsentLabel">
            <input type="checkbox" checked={consentDataAccepted} onChange={toggleConsentData} />
            <span>
              Wyrażam zgodę na wysyłanie moich pytań i historii czatu do Google Gemini (przez serwer aplikacji, jeśli używa proxy).
            </span>
          </label>
        </div>
        {hasError && (
          <p id="ai-chat-api-key-error" className="apiKeyError" role="alert">
            {apiKeyError}
          </p>
        )}
        <div className="apiKeyActions">
          <button className="execution-btn execution-btn--run apiKeyPrimary" type="submit" disabled={!canSave}>
            {t('aiChat.apiKey.save')}
          </button>
          {hasApiKey && (
            <>
              <button className="apiKeySecondary" type="button" onClick={closeApiKeyModal}>
                {t('actions.cancel')}
              </button>
              <button className="apiKeySecondary apiKeyDanger" type="button" onClick={clearApiKey}>
                {t('aiChat.apiKey.clear')}
              </button>
            </>
          )}
        </div>
      </form>
    </div>
  );
};

export default ApiKeyDialog;