import { ReactNode } from 'react';
import { EmptyState, ErrorBanner, LoadingSkeleton } from './Feedback';

export interface Column<T> {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
  className?: string;
}

interface Props<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
  empty?: { title: string; text?: string; action?: ReactNode };
  caption?: string; // read by screen readers
}

/**
 * Table that shows loading, error and empty states for you.
 * On phones each row turns into a small card (each cell gets its column name as a label).
 */
export default function DataTable<T>({ columns, rows, rowKey, loading, error, onRetry, empty, caption }: Props<T>) {
  if (error) return <ErrorBanner message={error} onRetry={onRetry} />;
  if (loading && rows.length === 0) return <LoadingSkeleton lines={4} />;
  if (rows.length === 0) {
    return <EmptyState title={empty?.title ?? 'Nothing to show'} text={empty?.text} action={empty?.action} />;
  }
  return (
    <div className="table-wrap">
      <table className="data-table">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col" className={c.className}>{c.header}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)}>
              {columns.map((c) => (
                <td key={c.key} data-label={c.header} className={c.className}>{c.render(row)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
