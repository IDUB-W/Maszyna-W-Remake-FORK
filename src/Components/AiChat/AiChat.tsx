'use client';

import { useEffect, useState, type FormEvent, type KeyboardEvent, type MouseEvent } from 'react';
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { useI18n } from '@/I18n/Hooks/UseI18n';
import { ApiState } from '@/Components/AiChat/Types/Chat';
import type { AiChatProps } from '@/Components/AiChat/Types/Props';
import { NativeLocalLlm } from '@/Shared/Native/NativeLocalLlm';
import AiChatTrashIcon from './Ui/AiChatTrashIcon';
import ApiKeyDialog from './Ui/ApiKeyDialog';
import ChatComposer from './Ui/ChatComposer';
import ChatConversation from './Ui/ChatConversation';
import ChatSuggestions from './Ui/ChatSuggestions';
import { useChatSession } from './Hooks/UseChatSession';
import { isCheckingModel } from './Helpers/ChatRequests';
import { useChatPanel } from './Hooks/UseChatPanel';
import { USE_LOCAL_MODEL } from './ChatConfig';

const MODEL_LICENSE_URL = '/licenses/qwen-apache-2.0.txt';

const AiChat = ({ visible = false, title = '', placeholder = '', instruction = '', onClose }: AiChatProps) => {
  const { t } = useI18n();
  const session = useChatSession(visible);
  const {
    state,
    patch,
    isLocalMode,
    setMode,
    hasApiKey,
    showApiKeyGate,
    inputDisabled,
    openApiKeyModal,
    closeApiKeyModal,
    toggleConsentTerms,
    toggleConsentData,
    saveApiKey,
    clearApiKey,
    cancelResponse,
    resetConversation,
    sendUserMessage,
  } = session;
  const panel = useChatPanel(visible, showApiKeyGate, state.messages);
  const apiReady = hasApiKey && state.apiConsentAccepted;

  const [modelPresent, setModelPresent] = useState<boolean | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadPercent, setDownloadPercent] = useState(0);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [licenseText, setLicenseText] = useState<string | null>(null);
  const [licenseError, setLicenseError] = useState(false);

  const loadLicenseText = async (open: boolean) => {
    if (!open || licenseText !== null) {
      return;
    }

    setLicenseError(false);
    try {
      const response = await fetch(MODEL_LICENSE_URL);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      setLicenseText(await response.text());
    } catch {
      setLicenseError(true);
    }
  };

  useEffect(() => {
    if (!USE_LOCAL_MODEL || !Capacitor.isNativePlatform()) {
      return;
    }

    let active = true;
    let handle: PluginListenerHandle | undefined;

    NativeLocalLlm.addListener('downloadProgress', (event) => {
      if (active) {
        setDownloadPercent(event.percent);
      }
    })
      .then((h) => {
        if (active) {
          handle = h;
        } else {
          void h.remove();
        }
      })
      .catch(() => {});

    return () => {
      active = false;
      void handle?.remove();
    };
  }, []);

  useEffect(() => {
    if (!visible || !isLocalMode || !Capacitor.isNativePlatform()) {
      return;
    }

    let active = true;
    NativeLocalLlm.getStatus()
      .then((s) => {
        if (active) {
          setModelPresent(s.modelPresent);
        }
      })
      .catch(() => {
        if (active) {
          setModelPresent(false);
        }
      });

    return () => {
      active = false;
    };
  }, [visible, isLocalMode]);

  const startDownload = async () => {
    setDownloadError(null);
    setDownloading(true);
    setDownloadPercent(0);
    try {
      await NativeLocalLlm.downloadModel();
      const status = await NativeLocalLlm.getStatus();
      setModelPresent(status.modelPresent);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (!msg.includes('DOWNLOAD_CANCELLED')) {
        setDownloadError(msg);
      }
    } finally {
      setDownloading(false);
    }
  };

  const cancelLocalDownload = () => {
    void NativeLocalLlm.cancelDownload();
  };

  const removeLocalModel = async () => {
    setDownloadError(null);
    try {
      await NativeLocalLlm.deleteModel();
      setModelPresent(false);
      setDownloadPercent(0);
    } catch (error) {
      setDownloadError(error instanceof Error ? error.message : String(error));
    }
  };

  const closeOverlay = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) {
      onClose?.();
    }
  };

  const handleEscape = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape') {
      return;
    }

    event.stopPropagation();
    if (state.showApiKeyModal && apiReady) {
      closeApiKeyModal();
    } else {
      onClose?.();
    }
  };

  const updateMessageDraft = (text: string) => patch({ text });
  const updateApiKeyDraft = (apiKeyDraft: string) => patch({ apiKeyDraft });
  const toggleKeyVisibility = () => patch({ showApiKeyValue: !state.showApiKeyValue });
  const dismissSuggestions = () => patch({ showSuggestions: false });

  const selectSuggestion = (text: string) => {
    patch({ text });
    if (!isLocalMode && !apiReady) {
      openApiKeyModal();
    } else {
      panel.focusPrimary();
    }
  };

  const saveKeyAndFocus = (event: FormEvent<HTMLFormElement>) => {
    if (saveApiKey(event)) {
      panel.focusPrimary();
    }
  };

  if (!visible) {
    return null;
  }

  return (
    <div className="chatOverlay" onClick={closeOverlay}>
      <div
        ref={panel.dialog}
        tabIndex={-1}
        id="aiChat"
        className="chatPanel show"
        role="dialog"
        aria-modal="true"
        aria-label={title || t('aiChat.title')}
        style={{ width: panel.panelWidth }}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={handleEscape}
      >
        <div className="resizer" {...panel.resizeHandleProps} />
        <header className="chatHeader">
          <div className="chatHeaderTitle">
            <h1>{title || t('aiChat.title')}</h1>
            {isLocalMode ? (
              <span className="apiKeyChip apiKeyChipReady">{t('aiChat.local.badge')}</span>
            ) : (
              <span className={`apiKeyChip${apiReady ? ' apiKeyChipReady' : ''}`}>
                {t(apiReady ? 'aiChat.apiKey.savedBadge' : 'aiChat.apiKey.requiredBadge')}
              </span>
            )}
          </div>
          <div className="headerBtns">
            {!isLocalMode && (
              <button className="apiKeyBtn" type="button" onClick={openApiKeyModal} aria-label={t('aiChat.apiKey.buttonAria')}>
                {t(hasApiKey ? 'aiChat.apiKey.changeShort' : 'aiChat.apiKey.addShort')}
              </button>
            )}
            {isLocalMode && modelPresent && !downloading && (
              <button className="apiKeyBtn" type="button" onClick={removeLocalModel}>
                {t('aiChat.local.deleteModel')}
              </button>
            )}
            <button className="resetBtn" onClick={resetConversation} aria-label={t('aiChat.resetAria')}>
              <AiChatTrashIcon width="22" height="22" className="trashIcon" />
            </button>
            <button className="closeBtn" onClick={onClose} aria-label={t('aiChat.closeAria')}>
              &times;
            </button>
          </div>
        </header>
        {USE_LOCAL_MODEL && (
          <div className="aiModeSwitch" role="group" aria-label={t('aiChat.mode.aria')}>
            <button
              type="button"
              className={`apiKeyBtn${isLocalMode ? ' aiModeBtnActive' : ''}`}
              onClick={() => setMode('local')}
              aria-pressed={isLocalMode}
            >
              {t('aiChat.mode.local')}
            </button>
            <button
              type="button"
              className={`apiKeyBtn${!isLocalMode ? ' aiModeBtnActive' : ''}`}
              onClick={() => setMode('api')}
              aria-pressed={!isLocalMode}
            >
              {t('aiChat.mode.api')}
            </button>
          </div>
        )}
        <div className={`chatBody${showApiKeyGate ? ' chatBodyLocked' : ''}`}>
          {isLocalMode && (modelPresent === false || downloading || downloadError) && (
            <div className="healthBanner localModelBanner">
              {downloading ? (
                <>
                  <span>{t('aiChat.local.downloading', { percent: downloadPercent })}</span>
                  <progress max={100} value={downloadPercent} />
                  <button className="apiKeyBtn" type="button" onClick={cancelLocalDownload}>
                    {t('aiChat.local.cancelDownload')}
                  </button>
                </>
              ) : (
                <>
                  <span>
                    {downloadError
                      ? t('aiChat.local.downloadError', { error: downloadError })
                      : t('aiChat.local.modelNotDownloaded')}
                  </span>
                  <button className="apiKeyBtn" type="button" onClick={startDownload}>
                    {t('aiChat.local.downloadModel')}
                  </button>
                </>
              )}
              <div className="localModelLicense" style={{ width: '100%', fontSize: '0.8em' }}>
                <small>{t('aiChat.local.licenseNote')}</small>
                <details onToggle={(e) => void loadLicenseText(e.currentTarget.open)}>
                  <summary>{t('aiChat.local.licenseToggle')}</summary>
                  {licenseError && <p>{t('aiChat.local.licenseLoadError')}</p>}
                  {licenseText && (
                    <pre style={{ whiteSpace: 'pre-wrap', maxHeight: '180px', overflowY: 'auto' }}>
                      {licenseText}
                    </pre>
                  )}
                </details>
              </div>
            </div>
          )}
          <div id="conversation" ref={panel.conversation} inert={showApiKeyGate}>
            {isCheckingModel(state.apiState) && (
              <div className="healthBanner">
                <span>{t(state.apiState === ApiState.CHECKING ? 'aiChat.checking' : 'aiChat.waking')}</span>
                <span className="dots">
                  <span />
                  <span />
                  <span />
                </span>
              </div>
            )}
            {state.showSuggestions && !state.messages.length && (
              <ChatSuggestions onDismiss={dismissSuggestions} onSelect={selectSuggestion} />
            )}
            <ChatConversation messages={state.messages} currentAiMessageId={state.currentAiMessageId} cancelResponse={cancelResponse} />
          </div>
          <ChatComposer
            inert={showApiKeyGate}
            text={state.text}
            errorMessage={state.rateLimitMessage || state.generalError}
            updateText={updateMessageDraft}
            inputDisabled={inputDisabled}
            sendUserMessage={sendUserMessage}
            inputRef={panel.textInput}
            instruction={instruction}
            placeholder={placeholder}
          />
          {showApiKeyGate && (
            <ApiKeyDialog
              apiKeyDraft={state.apiKeyDraft}
              apiKeyError={state.apiKeyError}
              showApiKeyValue={state.showApiKeyValue}
              updateApiKeyDraft={updateApiKeyDraft}
              toggleKeyVisibility={toggleKeyVisibility}
              hasApiKey={apiReady}
              closeApiKeyModal={closeApiKeyModal}
              saveApiKey={saveKeyAndFocus}
              clearApiKey={clearApiKey}
              consentTermsAccepted={state.apiConsentTermsDraft}
              consentDataAccepted={state.apiConsentDataDraft}
              toggleConsentTerms={toggleConsentTerms}
              toggleConsentData={toggleConsentData}
              inputRef={panel.apiKeyInput}
            />
          )}
        </div>
      </div>
    </div>
  );
};

export default AiChat;