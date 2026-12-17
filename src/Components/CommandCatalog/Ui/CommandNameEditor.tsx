import { useI18n } from '@/I18n/Hooks/UseI18n';
import type { Action, Update } from '@/Shared/Types/Common';
import type { KeyboardEvent } from 'react';
import { ActionIcon } from './ActionIcon';

interface CommandNameEditorProps {
  commandInputValue: string;
  isEditingName: boolean;
  hasMatchingCommand: boolean;
  placeholder: string;
  changeInput: Update<string>;
  saveEdit: Action;
  cancelEdit: Action;
  addCommand: Action;
}

/** Renders the command name input. Renaming happens through the shared "Edit" button next to the microcode. */
export const CommandNameEditor = ({
  commandInputValue,
  isEditingName,
  hasMatchingCommand,
  placeholder,
  changeInput,
  saveEdit,
  cancelEdit,
  addCommand,
}: CommandNameEditorProps) => {
  const { t } = useI18n();
  const handleNameKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!isEditingName) {
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      saveEdit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      cancelEdit();
    }
  };

  return (
    <div data-editor-command-list="" className="commandInputSection">
      <div data-editor-command-list="" className="unifiedCommandInput">
        <input
          data-editor-command-list=""
          type="text"
          value={commandInputValue}
          onChange={(event) => changeInput(event.target.value)}
          onKeyDown={handleNameKey}
          placeholder={placeholder}
          className="commandInput"
        />
      </div>
      {!isEditingName && !hasMatchingCommand && (
        <button
          data-editor-command-list=""
          onClick={addCommand}
          disabled={!commandInputValue.trim()}
          title={t('commandList.addTitle')}
          className="execution-btn execution-btn--run"
        >
          <ActionIcon name="add" />
          <span data-editor-command-list="">{t('commandList.add')}</span>
        </button>
      )}
    </div>
  );
};
