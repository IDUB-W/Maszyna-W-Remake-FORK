import { Capacitor } from '@capacitor/core';
import { useI18n } from '@/I18n/Hooks/UseI18n';
import { NativeFileSaver } from '@/Shared/Native/NativeFileSaver';
import { parseCommandCatalog } from '../Helpers/CommandCatalog';
import type { CommandCatalog } from './UseCommandCatalog';

/** Imports validated catalogs and exports the full list, including temporarily hidden opcodes. */
export const useCommandCatalogFiles = ({ importCommands, fullListRef }: Pick<CommandCatalog, 'importCommands' | 'fullListRef'>) => {
  const { t } = useI18n();

  const loadCommandList = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.lst,.json';

    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) {
        return;
      }

      try {
        const commands = parseCommandCatalog(await file.text());
        importCommands(commands);
      } catch {
        alert(t('commandList.errors.loadFailed'));
      }
    };

    input.click();
  };

  /** Mobile only: e.g. "lista-rozkazow-2026-12-17_12-50.json", so files saved on the phone are easy to tell apart. */
  const buildFileName = () => {
    const now = new Date();
    const pad = (value: number) => String(value).padStart(2, '0');
    const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const time = `${pad(now.getHours())}-${pad(now.getMinutes())}`;
    return `${t('commandList.fileName')}-${date}_${time}.json`;
  };

  const downloadCommandList = async () => {
    const contents = JSON.stringify(fullListRef.current, null, 2);

    // The Android WebView ignores <a download>, so in the app the file is saved by a native plugin
    // and the user gets a confirmation with the location.
    if (Capacitor.getPlatform() === 'android') {
      try {
        const { path } = await NativeFileSaver.saveText({
          fileName: buildFileName(),
          content: contents,
          mimeType: 'application/json',
        });
        alert(t('commandList.downloaded', { path }));
      } catch (error) {
        alert(t('commandList.downloadFailed', { message: error instanceof Error ? error.message : String(error) }));
      }
      return;
    }

    const url = URL.createObjectURL(new Blob([contents], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'commandList.json';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  return { loadCommandList, downloadCommandList };
};
