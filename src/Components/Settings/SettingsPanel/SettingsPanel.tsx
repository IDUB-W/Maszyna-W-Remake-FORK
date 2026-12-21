'use client';

import { useState } from 'react';
import { useI18n } from '@/I18n/Hooks/UseI18n';
import type { SettingsPanelProps } from '@/Components/Settings/Types';
import PeopleSection from '../About/PeopleSection';
import { useSettingsColors } from './Hooks/UseSettingsColors';
import SettingsActions from './Ui/SettingsActions';
import SettingsAppearance from './Ui/SettingsAppearance';
import SettingsColors from './Ui/SettingsColors';
import SettingsEditor from './Ui/SettingsEditor';
import SettingsExtras from './Ui/SettingsExtras';
import SettingsNumbers from './Ui/SettingsNumbers';

const MODEL_LICENSE_URL = '/licenses/qwen-apache-2.0.txt';

const SettingsPanel = (props: SettingsPanelProps) => {
  const { t } = useI18n();
  const { isAnimated = false, isMobile, platform = '', creators = [], caregivers = [], onClose } = props;
  const colors = useSettingsColors(props.onColorChange);
  const [licenseText, setLicenseText] = useState<string | null>(null);
  const [licenseError, setLicenseError] = useState(false);

  const loadLicenseText = async (open: boolean) => {
    if (!open || licenseText !== null) {
      return;
    }

    setLicenseError(false);
    try {
      const response = await fetch(MODEL_LICENSE_URL);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      setLicenseText(await response.text());
    } catch {
      setLicenseError(true);
    }
  };

  return (
    <div
      id="settings"
      data-component="SettingsPanel"
      className={isAnimated ? 'slide-in' : 'slide-out'}
      onClick={(event) => event.stopPropagation()}
    >
      <header className="settingsHeader">
        <h1>{t('settings.title')}</h1>
        <div className="headerBtns">
          <button type="button" className="closeBtn" onClick={onClose} aria-label={t('settings.actions.close')}>
            &times;
          </button>
        </div>
      </header>
      <div className="settingsContent">
        <SettingsAppearance
          lightMode={props.lightMode}
          language={props.language}
          numberFormat={props.numberFormat}
          decSigned={props.decSigned}
          codeBits={props.codeBits}
          addresBits={props.addresBits}
          onUpdateLightMode={props.onUpdateLightMode}
          onUpdateLanguage={props.onUpdateLanguage}
          onUpdateNumberFormat={props.onUpdateNumberFormat}
          onUpdateDecSigned={props.onUpdateDecSigned}
        />
        <SettingsNumbers
          codeBits={props.codeBits}
          addresBits={props.addresBits}
          oddDelay={props.oddDelay}
          stepDelay={props.stepDelay}
          onUpdateCodeBits={props.onUpdateCodeBits}
          onUpdateAddresBits={props.onUpdateAddresBits}
          onUpdateOddDelay={props.onUpdateOddDelay}
          onUpdateStepDelay={props.onUpdateStepDelay}
        />
        {platform !== 'esp' && (
          <SettingsExtras
            extras={props.extras}
            addresBits={props.addresBits}
            interruptVectors={props.interruptVectors}
            onUpdateExtras={props.onUpdateExtras}
            onUpdateInterruptVectors={props.onUpdateInterruptVectors}
          />
        )}
        <SettingsEditor
          autocompleteEnabled={props.autocompleteEnabled}
          autoResetOnAsmCompile={props.autoResetOnAsmCompile}
          onUpdateAutocompleteEnabled={props.onUpdateAutocompleteEnabled}
          onUpdateAutoResetOnAsmCompile={props.onUpdateAutoResetOnAsmCompile}
        />
        <SettingsActions
          onOpenLabDialog={props.onOpenLabDialog}
          onResetValues={props.onResetValues}
          onDefaultSettings={props.onDefaultSettings}
          onOpenCommandList={props.onOpenCommandList}
        />
        {platform === 'esp' && <SettingsColors {...colors} />}
        {isMobile && <PeopleSection title={t('settings.people.caregivers')} people={caregivers} showGithub={false} />}
        {isMobile && <PeopleSection title={t('settings.people.creators')} people={creators} />}
        {isMobile && (
          <section className="modelLicenseSection">
            <h3 className="modelLicenseTitle">{t('aiChat.local.badge')}</h3>
            <p className="modelLicenseNote">{t('aiChat.local.licenseNote')}</p>
            <details className="modelLicenseDetails" onToggle={(event) => void loadLicenseText(event.currentTarget.open)}>
              <summary>{t('aiChat.local.licenseToggle')}</summary>
              {licenseError && <p className="modelLicenseError">{t('aiChat.local.licenseLoadError')}</p>}
              {licenseText && <pre className="modelLicenseText">{licenseText}</pre>}
            </details>
          </section>
        )}
      </div>
    </div>
  );
};

export default SettingsPanel;