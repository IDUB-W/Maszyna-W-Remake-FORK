'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { Capacitor } from '@capacitor/core';
import { useI18n } from '@/I18n/Hooks/UseI18n';
import { NativeSpeech } from '@/Shared/Native/NativeSpeech';
import type { ChatMessage } from '@/Components/AiChat/Types/Chat';
import type { ChatSession } from '../Hooks/UseChatSession';
import MessageContent from './MessageContent';
import ReportReplyButton from './ReportReplyButton';

interface ChatMessageBubbleProps {
  message: ChatMessage;
  isTyping: boolean;
  cancelResponse: ChatSession['cancelResponse'];
}

let activeSpeakerId: string | null = null;
const speakerListeners = new Set<() => void>();

const setActiveSpeaker = (id: string | null) => {
  activeSpeakerId = id;
  speakerListeners.forEach((listener) => listener());
};

const subscribeSpeaker = (listener: () => void) => {
  speakerListeners.add(listener);
  return () => {
    speakerListeners.delete(listener);
  };
};

const getActiveSpeaker = () => activeSpeakerId;

let speechEndListenerPromise: Promise<void> | null = null;

const ensureSpeechEndListener = (): Promise<void> => {
  if (!Capacitor.isNativePlatform()) {
    return Promise.resolve();
  }
  speechEndListenerPromise ??= NativeSpeech.addListener('speechEnded', () => {
    setActiveSpeaker(null);
  })
    .then(() => undefined)
    .catch(() => {
      speechEndListenerPromise = null;
    });
  return speechEndListenerPromise;
};

const getSpeechLanguage = (locale: string): 'pl' | 'en' => (locale.startsWith('en') ? 'en' : 'pl');

const toSpeechText = (text: string): string => {
  const withoutCodeBlocks = text.replace(/```[\s\S]*?```/g, ' ');
  const clean = (raw: string) =>
    raw
      .replace(/```/g, ' ')
      .replace(/`([^`]*)`/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[*_~#>]+/g, ' ')
      .replace(/^\s*[-+]\s+/gm, '')
      .replace(/\s+/g, ' ')
      .trim();

  return clean(withoutCodeBlocks) || clean(text);
};

const mapTtsErrorKey = (error: unknown): string => {
  const msg = error instanceof Error ? error.message : String(error);
  if (msg.includes('TTS_NOT_READY')) {
    return 'aiChat.voice.errors.ttsNotReady';
  }
  if (msg.includes('LANGUAGE_UNAVAILABLE')) {
    return 'aiChat.voice.errors.languageUnavailable';
  }
  if (msg.includes('TEXT_TOO_LONG')) {
    return 'aiChat.voice.errors.textTooLong';
  }
  return 'aiChat.voice.errors.ttsFailed';
};

/** Displays one message and a cancellable typing indicator for the active assistant reply. */
export const ChatMessageBubble = ({ message, isTyping, cancelResponse }: ChatMessageBubbleProps) => {
  const { t, locale } = useI18n();
  const [isNative, setIsNative] = useState(false);
  const [speechError, setSpeechError] = useState<string | null>(null);
  const currentSpeakerId = useSyncExternalStore(subscribeSpeaker, getActiveSpeaker, () => null);
  const isSpeaking = currentSpeakerId === message.id;

  const isAssistant = message.sender === 'assistant';
  const isReplyInProgress = isAssistant && isTyping;
  const timestamp = new Date(message.timestamp).toLocaleTimeString(locale || undefined, {
    hour: '2-digit',
    minute: '2-digit',
  });

  useEffect(() => {
    setIsNative(Capacitor.isNativePlatform());
  }, []);

  useEffect(
    () => () => {
      if (activeSpeakerId === message.id) {
        setActiveSpeaker(null);
        void NativeSpeech.stop().catch(() => {});
      }
    },
    [message.id],
  );

  const handleSpeak = async () => {
    const cleanText = toSpeechText(message.text);
    if (!cleanText) {
      return;
    }

    setSpeechError(null);
    setActiveSpeaker(message.id);
    try {
      await ensureSpeechEndListener();
      if (activeSpeakerId !== message.id) {
        return;
      }
      await NativeSpeech.speak({ text: cleanText, language: getSpeechLanguage(locale) });
    } catch (error) {
      if (activeSpeakerId === message.id) {
        setActiveSpeaker(null);
      }
      setSpeechError(t(mapTtsErrorKey(error)));
    }
  };

  const handleStopSpeech = async () => {
    setSpeechError(null);
    setActiveSpeaker(null);
    await NativeSpeech.stop().catch(() => {});
  };

  const renderMessageText = () => {
    if (isReplyInProgress && !message.text) {
      return (
        <span className="typing">
          <span />
          <span />
          <span />
        </span>
      );
    }

    if (isAssistant) {
      return <MessageContent text={message.text} />;
    }

    return message.text;
  };

  return (
    <div className={`messageBubble ${isAssistant ? 'messageAi' : 'messageUser'}`}>
      <div className="iconWrapper">{isAssistant ? 'AI' : ''}</div>
      <div className="messageContent">
        <div className="messageHeader">
          <span className="senderName">{t(isAssistant ? 'aiChat.senderAi' : 'aiChat.senderUser')}</span>
          <span className={`timestamp${isReplyInProgress ? ' timestampAssistant' : ''}`}>{timestamp}</span>
          {isReplyInProgress && (
            <button className="cancelBtn" type="button" onClick={cancelResponse} aria-label={t('aiChat.cancel')}>
              &times;
            </button>
          )}
        </div>
        <div className={`messageText${isAssistant ? ' messageTextAssistant' : ''}`}>{renderMessageText()}</div>
        {isAssistant && !isReplyInProgress && message.text.trim() && (
          <>
            {message.sources && message.sources.length > 0 && (
              <details className="messageSources">
                <summary className="messageSourcesSummary">
                  Źródła ({message.sources.length})
                </summary>
                <ul className="messageSourcesList">
                  {message.sources.map((source) => (
                    <li key={source}>{source}</li>
                  ))}
                </ul>
              </details>
            )}
            <div className="messageActions">
              {isNative && (
                <button
                  type="button"
                  className="reportReplyTrigger voiceBtn"
                  onClick={() => {
                    void (isSpeaking ? handleStopSpeech() : handleSpeak());
                  }}
                  aria-pressed={isSpeaking}
                  aria-label={t(isSpeaking ? 'aiChat.voice.stopSpeaking' : 'aiChat.voice.speak')}
                >
                  {isSpeaking ? (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <rect x="6" y="6" width="12" height="12" rx="2" />
                    </svg>
                  ) : (
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
                    </svg>
                  )}
                </button>
              )}
              <ReportReplyButton messageId={message.id} messageText={message.text} />
            </div>
            {isNative && speechError && (
              <span className="voiceError" role="alert">
                {speechError}
              </span>
            )}
          </>
        )}
      </div>
    </div>
  );
};