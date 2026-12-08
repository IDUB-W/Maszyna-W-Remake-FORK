'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Browser } from '@capacitor/browser';
import './ReportDialog.css';

interface ReportDialogProps {
  open: boolean;
  onClose: () => void;
}

const REPOSITORY = 'k-sancar/test-issues';

export function ReportDialog({ open, onClose }: ReportDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const submitReport = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (!title.trim() || !description.trim()) return;

    const params = new URLSearchParams({
      title: title.trim(),
      body: description.trim(),
    });

    const url = `https://github.com/${REPOSITORY}/issues/new?${params}`;

    try {
      setError('');
      await Browser.open({ url });
      onClose();
    } catch {
      setError('Nie udało się otworzyć GitHuba.');
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="report-dialog"
      onClose={onClose}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
    >
      <form onSubmit={submitReport}>
        <h2>Zgłoś problem</h2>

        <label htmlFor="report-title">Tytuł zgłoszenia</label>
        <input
          id="report-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
        />

        <label htmlFor="report-description">Opis problemu</label>
        <textarea
          id="report-description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          required
        />

        <small>
          Zgłoszenie będzie publiczne po opublikowaniu na GitHubie
          w publicznym repozytorium. Nie podawaj danych osobowych.
        </small>

        {error && <p role="alert">{error}</p>}

        <div className="report-actions">
          <button type="button" onClick={onClose}>
            Anuluj
          </button>

          <button
            type="submit"
            disabled={!title.trim() || !description.trim()}
          >
            Przejdź do GitHuba
          </button>
        </div>
      </form>
    </dialog>
  );
}