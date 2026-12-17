import { registerPlugin } from '@capacitor/core';

interface NativeFileSaverPlugin {
  saveText(options: { fileName: string; content: string; mimeType?: string }): Promise<{ path: string }>;
}

/** Saves files on the phone (android/app/src/main/java/com/idubw/maszynaw/FileSaverPlugin.kt). */
export const NativeFileSaver = registerPlugin<NativeFileSaverPlugin>('FileSaver');
