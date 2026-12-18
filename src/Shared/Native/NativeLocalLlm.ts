import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface LocalLlmStatus {
  modelPath: string;
  modelPresent: boolean;
  loaded: boolean;
}

export interface LocalLlmDownloadProgress {
  downloaded: number;
  total: number;
  percent: number;
}

interface NativeLocalLlmPlugin {
  getStatus(): Promise<LocalLlmStatus>;
  loadModel(): Promise<void>;
  generate(options: { prompt: string }): Promise<{ text: string }>;
  cancel(): Promise<void>;
  addListener(eventName: 'token', listenerFunc: (event: { text: string }) => void): Promise<PluginListenerHandle>;

  downloadModel(options?: { url?: string }): Promise<{ modelPath: string; size: number }>;
  cancelDownload(): Promise<void>;
  deleteModel(): Promise<{ deleted: boolean }>;
  addListener(eventName: 'downloadProgress', listenerFunc: (event: LocalLlmDownloadProgress) => void): Promise<PluginListenerHandle>;
}

/** Qwen running on the phone (android/app/src/main/java/com/idubw/maszynaw/LocalLlmPlugin.kt). */
export const NativeLocalLlm = registerPlugin<NativeLocalLlmPlugin>('LocalLlm');