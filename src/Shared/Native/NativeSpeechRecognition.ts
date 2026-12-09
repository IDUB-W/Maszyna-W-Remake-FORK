
import {
  registerPlugin,
  type PluginListenerHandle,
} from '@capacitor/core';

export interface SpeechRecognitionResult {
  transcript: string;
}

export interface SpeechRecognitionError {
  code: number;
  message: string;
}

interface NativeSpeechRecognitionPlugin {
  startListening(options: {
    language: 'pl' | 'en';
  }): Promise<void>;

  stopListening(): Promise<void>;

  cancelListening(): Promise<void>;

  addListener(
    eventName: 'listeningStarted' | 'listeningEnded',
    listenerFunc: () => void
  ): Promise<PluginListenerHandle>;

  addListener(
    eventName: 'partialResult' | 'result',
    listenerFunc: (event: SpeechRecognitionResult) => void
  ): Promise<PluginListenerHandle>;

  addListener(
    eventName: 'error',
    listenerFunc: (event: SpeechRecognitionError) => void
  ): Promise<PluginListenerHandle>;
}

export const NativeSpeechRecognition =
  registerPlugin<NativeSpeechRecognitionPlugin>(
    'NativeSpeechRecognition'
  );
