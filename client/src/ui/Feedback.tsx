import { ReactNode } from 'react';

export function EmptyState({ title, text, action }: { title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="empty-state">
      <b>{title}</b>
      {text && <p className="muted">{text}</p>}
      {action}
    </div>
  );
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="error banner" role="alert">
      <span>{message}</span>
      {onRetry && <button type="button" className="small secondary" onClick={onRetry}>Try again</button>}
    </div>
  );
}

/** Grey placeholder lines shown while data loads. */
export function LoadingSkeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className="skeleton-group" role="status" aria-label="Loading">
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="skeleton-line" style={{ width: `${100 - (i % 3) * 12}%` }} />
      ))}
    </div>
  );
}
