interface Props {
  page: number; // 1-based
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
}

export default function Pagination({ page, pageSize, total, onPageChange }: Props) {
  if (total <= pageSize) return null;
  const pages = Math.ceil(total / pageSize);
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  return (
    <nav className="pagination" aria-label="Pages">
      <span className="muted">Showing {from}–{to} of {total}</span>
      <div className="row-actions">
        <button type="button" className="small secondary" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>Previous</button>
        <span className="page-count">Page {page} of {pages}</span>
        <button type="button" className="small secondary" disabled={page >= pages} onClick={() => onPageChange(page + 1)}>Next</button>
      </div>
    </nav>
  );
}
