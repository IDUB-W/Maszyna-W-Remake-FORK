'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { useI18n } from '@/I18n/Hooks/UseI18n';
import { NativeSpeechRecognition } from '@/Shared/Native/NativeSpeechRecognition';
import type { ChatComposerProps } from '../Types/Props';

const getSpeechLanguage = (locale: string): 'pl' | 'en' => (locale.startsWith('en') ? 'en' : 'pl');

const mergeTranscript = (base: string, transcript: string): string => {
  const trimmed = transcript.trim();
  if (!trimmed) {
    return base;
  }
  const trimmedBase = base.trimEnd();
  return trimmedBase ? `${trimmedBase} ${trimmed}` : trimmed;
};

const mapSttErrorKey = (error: string): string => {
  if (error.includes('MICROPHONE_PERMISSION_DENIED') || error.includes('INSUFFICIENT_PERMISSIONS')) {
    return 'aiChat.voice.errors.permissionDenied';
  }
  if (error.includes('SPEECH_RECOGNITION_UNAVAILABLE')) {
    return 'aiChat.voice.errors.unavailable';
  }
  if (error.includes('NO_MATCH') || error.includes('SPEECH_TIMEOUT')) {
    return 'aiChat.voice.errors.noMatch';
  }
  if (error.includes('NETWORK_ERROR') || error.includes('NETWORK_TIMEOUT')) {
    return 'aiChat.voice.errors.network';
  }
  return 'aiChat.voice.errors.sttFailed';
};

const ChatComposer = ({
  text,
  errorMessage,
  updateText,
  inputDisabled,
  sendUserMessage,
  inputRef,
  placeholder,
  inert,
}: ChatComposerProps) => {
  const { t, locale } = useI18n();
  const [isNative, setIsNative] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const baseTextRef = useRef('');
  const acceptingResultsRef = useRef(false);
  const updateTextRef = useRef(updateText);
  const translateRef = useRef(t);

  useEffect(() => {
    updateTextRef.current = updateText;
  }, [updateText]);

  useEffect(() => {
    translateRef.current = t;
  }, [t]);

  useEffect(() => {
    const native = Capacitor.isNativePlatform();
    setIsNative(native);
    if (!native) {
      return;
    }

    let mounted = true;
    const handles: PluginListenerHandle[] = [];

    const register = async (setup: Promise<PluginListenerHandle>) => {
      try {
        const handle = await setup;
        if (mounted) {
          handles.push(handle);
        } else {
          void handle.remove();
        }
      } catch {
        // Plugin may be unavailable in non-standard builds.
      }
    };

    void register(
      NativeSpeechRecognition.addListener('listeningStarted', () => {
        if (mounted && acceptingResultsRef.current) {
          setIsListening(true);
        }
      }),
    );

    void register(
      NativeSpeechRecognition.addListener('partialResult', ({ transcript }) => {
        if (mounted && acceptingResultsRef.current) {
          updateTextRef.current(mergeTranscript(baseTextRef.current, transcript));
        }
      }),
    );

    void register(
      NativeSpeechRecognition.addListener('result', ({ transcript }) => {
        if (mounted && acceptingResultsRef.current) {
          updateTextRef.current(mergeTranscript(baseTextRef.current, transcript));
        }
      }),
    );

    void register(
      NativeSpeechRecognition.addListener('error', ({ message }) => {
        if (mounted && acceptingResultsRef.current) {
          setVoiceError(translateRef.current(mapSttErrorKey(message)));
        }
      }),
    );

    void register(
      NativeSpeechRecognition.addListener('listeningEnded', () => {
        acceptingResultsRef.current = false;
        if (mounted) {
          setIsListening(false);
        }
      }),
    );

    return () => {
      mounted = false;
      if (acceptingResultsRef.current) {
        acceptingResultsRef.current = false;
        void NativeSpeechRecognition.cancelListening().catch(() => {});
      }
      handles.forEach((handle) => {
        void handle.remove();
      });
    };
  }, []);

  const toggleListening = async () => {
    setVoiceError(null);

    if (isListening) {
      try {
        await NativeSpeechRecognition.stopListening();
      } catch (error) {
        acceptingResultsRef.current = false;
        setIsListening(false);
        setVoiceError(t(mapSttErrorKey(error instanceof Error ? error.message : String(error))));
      }
      return;
    }

    baseTextRef.current = text;
    acceptingResultsRef.current = true;
    try {
      await NativeSpeechRecognition.startListening({ language: getSpeechLanguage(locale) });
      if (acceptingResultsRef.current) {
        setIsListening(true);
      }
    } catch (error) {
      acceptingResultsRef.current = false;
      setIsListening(false);
      setVoiceError(t(mapSttErrorKey(error instanceof Error ? error.message : String(error))));
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (acceptingResultsRef.current || isListening) {
      acceptingResultsRef.current = false;
      setIsListening(false);
      void NativeSpeechRecognition.cancelListening().catch(() => {});
    }
    setVoiceError(null);
    sendUserMessage(event);
  };

  return (
    <div className="inputArea" inert={inert}>
      {errorMessage && <p className="inputError">{errorMessage}</p>}
      {voiceError && (
        <p className="inputError voiceError" role="alert">
          {voiceError}
        </p>
      )}
      {isListening && <p className="voiceStatus">{t('aiChat.voice.listening')}</p>}
      <form onSubmit={handleSubmit}>
        <input
          ref={inputRef}
          value={text}
          onChange={(event) => {
            if (voiceError) {
              setVoiceError(null);
            }
            updateText(event.target.value);
          }}
          placeholder={placeholder || t('aiChat.placeholder')}
          aria-label={placeholder || t('aiChat.placeholder')}
          type="text"
          disabled={inputDisabled}
          aria-disabled={inputDisabled}
        />
        {isNative && (
          <button
            className={`apiKeyBtn voiceBtn${isListening ? ' voiceBtnActive' : ''}`}
            type="button"
            onClick={() => {
              void toggleListening();
            }}
            disabled={inputDisabled && !isListening}
            aria-pressed={isListening}
            aria-label={t(isListening ? 'aiChat.voice.stopListening' : 'aiChat.voice.startListening')}
          >
            {isListening ? (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <rect x="6" y="6" width="12" height="12" rx="2" />
              </svg>
            ) : (
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="9" y="3" width="6" height="11" rx="3" />
                <path d="M5 10v1a7 7 0 0 0 14 0v-1" />
                <line x1="12" y1="18" x2="12" y2="21" />
                <line x1="8" y1="21" x2="16" y2="21" />
              </svg>
            )}
          </button>
        )}
        <button className="execution-btn execution-btn--run" type="submit" disabled={inputDisabled || !text.trim()}>
          {t('aiChat.send')}
        </button>
      </form>
    </div>
  );
};

export default ChatComposer;