import { registerPlugin } from '@capacitor/core';

interface NativeSpeechPlugin {
  speak(options: {
    text: string;
    language: 'pl' | 'en';
  }): Promise<void>;

  stop(): Promise<void>;
}

export const NativeSpeech =
  registerPlugin<NativeSpeechPlugin>('NativeSpeech');