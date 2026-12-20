import { registerPlugin } from '@capacitor/core';

export interface NotificationPermissionResult {
  granted: boolean;
}

export interface DownloadNotificationOptions {
  title?: string;
  text?: string;
  progress?: number;
}

export interface AssistantNotificationOptions {
  title?: string;
  text?: string;
}

interface NativeAssistantServicePlugin {
  ensurePermission(): Promise<NotificationPermissionResult>;
  showDownload(options?: DownloadNotificationOptions): Promise<void>;
  showGenerating(options?: AssistantNotificationOptions): Promise<void>;
  finishWithReplyReady(options?: AssistantNotificationOptions): Promise<void>;
  stop(): Promise<void>;
}

export const NativeAssistantService =
  registerPlugin<NativeAssistantServicePlugin>('NativeAssistantService');