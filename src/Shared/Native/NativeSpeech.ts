import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';

interface NativeSpeechPlugin {
  speak(options: {
    text: string;
    language: 'pl' | 'en';
  }): Promise<void>;

  stop(): Promise<void>;

  addListener(
    eventName: 'speechEnded',
    listenerFunc: () => void
  ): Promise<PluginListenerHandle>;
}

export const NativeSpeech =
  registerPlugin<NativeSpeechPlugin>('NativeSpeech');