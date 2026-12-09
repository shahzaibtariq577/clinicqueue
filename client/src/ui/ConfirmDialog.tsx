import { ReactNode, useEffect, useRef } from 'react';

interface Props {
  open: boolean;
  title: string;
  /** Say what will happen, in plain words. */
  message: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Replaces window.confirm: keyboard friendly, Escape cancels, focus starts on the safe button. */
export default function ConfirmDialog({ open, title, message, confirmLabel, cancelLabel = 'Keep it', danger, busy, onConfirm, onCancel }: Props) {
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onCancel();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, busy, onCancel]);

  if (!open) return null;
  return (
    <div className="dialog-backdrop no-print" onClick={() => !busy && onCancel()}>
      <div
        className="dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-text"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="confirm-title">{title}</h2>
        <div id="confirm-text" className="dialog-text">{message}</div>
        <div className="dialog-actions">
          <button ref={cancelRef} type="button" className="secondary" disabled={busy} onClick={onCancel}>{cancelLabel}</button>
          <button type="button" className={danger ? 'danger' : ''} disabled={busy} onClick={onConfirm}>
            {busy ? 'Please wait...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
