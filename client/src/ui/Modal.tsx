import { ReactNode, useEffect, useRef } from 'react';
import Icon from './Icon';

interface Props {
  open: boolean;
  title: string;
  onClose: () => void;
  /** While true (saving), Escape, the X and the dark area do nothing. */
  busy?: boolean;
  children: ReactNode;
}

/** A centred pop-up for short forms. Escape or the dark area closes it (unless busy). */
export default function Modal({ open, title, onClose, busy, children }: Props) {
  const closeRef = useRef<HTMLButtonElement>(null);

  // Focus the first field once when it opens (not on every re-render, which would steal focus while typing).
  useEffect(() => {
    if (!open) return;
    const first = closeRef.current?.closest('[role="dialog"]')?.querySelector<HTMLElement>('input, select, textarea');
    (first ?? closeRef.current)?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, busy, onClose]);

  if (!open) return null;
  return (
    <div className="ui-modal-backdrop no-print" onClick={() => !busy && onClose()}>
      <div className="ui-modal" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="ui-modal-head">
          <h2>{title}</h2>
          <button ref={closeRef} type="button" className="icon-btn" aria-label="Close" disabled={busy} onClick={onClose}>
            <Icon name="close" size={18} />
          </button>
        </div>
        <div className="ui-modal-body">{children}</div>
      </div>
    </div>
  );
}
