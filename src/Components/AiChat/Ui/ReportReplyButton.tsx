'use client';

import { useState, type FormEvent } from 'react';
import { Browser } from '@capacitor/browser';
import { useI18n } from '@/I18n/Hooks/UseI18n';

interface ReportReplyButtonProps {
  messageId: string;
  messageText: string;
}

const REPOSITORY = 'k-sancar/test-issues';

const REPORT_REASON_KEYS = [
  'aiChat.report.reasons.harmful',
  'aiChat.report.reasons.factualError',
  'aiChat.report.reasons.other',
] as const;

export const ReportReplyButton = ({
  messageId,
  messageText,
}: ReportReplyButtonProps) => {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [reasonKey, setReasonKey] = useState<string>(REPORT_REASON_KEYS[0]);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const reason = t(reasonKey);
    const preview = messageText.slice(0, 500);
    const params = new URLSearchParams({
      title: t('aiChat.report.issueTitle', { reason }),
      body: t('aiChat.report.issueBody', { reason, messageId, preview }),
    });

    await Browser.open({ url: `https://github.com/${REPOSITORY}/issues/new?${params}` });
    setSubmitted(true);
    setOpen(false);
  };

  if (submitted) {
    return <span className="reportReplyDone">{t('aiChat.report.submitted')}</span>;
  }

  return (
    <div className="reportReplyWrap">
      <button type="button" className="reportReplyTrigger" onClick={() => setOpen((value) => !value)}>
        {t('aiChat.report.trigger')}
      </button>
      {open && (
        <form className="reportReplyForm" onSubmit={handleSubmit}>
          <select
            value={reasonKey}
            onChange={(event) => setReasonKey(event.target.value)}
            aria-label={t('aiChat.report.reasonAria')}
          >
            {REPORT_REASON_KEYS.map((key) => (
              <option key={key} value={key}>
                {t(key)}
              </option>
            ))}
          </select>
          <div className="reportReplyActions">
            <button type="button" onClick={() => setOpen(false)}>
              {t('actions.cancel')}
            </button>
            <button type="submit">{t('aiChat.report.submit')}</button>
          </div>
        </form>
      )}
    </div>
  );
};

export default ReportReplyButton;