'use client';

import { useState, type FormEvent } from 'react';
import { Browser } from '@capacitor/browser';

interface ReportReplyButtonProps {
  messageId: string;
  messageText: string;
}

const REPOSITORY = 'k-sancar/test-issues';

const REPORT_REASONS = [
  'Nieprawdziwa lub szkodliwa treść',
  'Błąd merytoryczny',
  'Inne',
] as const;

export const ReportReplyButton = ({
  messageId,
  messageText,
}: ReportReplyButtonProps) => {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<string>(REPORT_REASONS[0]);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const preview = messageText.slice(0, 500);
    const params = new URLSearchParams({
      title: `[AI] Zgłoszenie odpowiedzi (${reason})`,
      body: `Powód: ${reason}\nID wiadomości: ${messageId}\n\nPodgląd odpowiedzi:\n${preview}`,
    });

    await Browser.open({ url: `https://github.com/${REPOSITORY}/issues/new?${params}` });
    setSubmitted(true);
    setOpen(false);
  };

  if (submitted) {
    return <span className="reportReplyDone">Zgłoszono odpowiedź</span>;
  }

  return (
    <div className="reportReplyWrap">
      <button type="button" className="reportReplyTrigger" onClick={() => setOpen((value) => !value)}>
        Zgłoś odpowiedź
      </button>
      {open && (
        <form className="reportReplyForm" onSubmit={handleSubmit}>
          <select value={reason} onChange={(event) => setReason(event.target.value)} aria-label="Powód zgłoszenia">
            {REPORT_REASONS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
          <div className="reportReplyActions">
            <button type="button" onClick={() => setOpen(false)}>
              Anuluj
            </button>
            <button type="submit">Wyślij</button>
          </div>
        </form>
      )}
    </div>
  );
};

export default ReportReplyButton;