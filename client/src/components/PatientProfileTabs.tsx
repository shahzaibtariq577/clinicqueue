import { useEffect, useState } from 'react';
import { api } from '../api';
import { formatClock, formatDateTime, formatDay, rupees } from '../format';
import { PageInfo, ProfilePayment, ProfilePrescription, ProfileVisit } from '../types';
import { Column, DataTable, EmptyState, ErrorBanner, LoadingSkeleton, Pagination, StatusBadge } from '../ui';
import '../patientProfile.css';

const PAGE_SIZE = 10;

/** Loads one page of a profile list from the server (the list is only fetched when its tab is opened). */
function usePagedList<T extends PageInfo>(path: string, page: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let ignore = false;
    setError('');
    api<T>(`${path}?page=${page}&pageSize=${PAGE_SIZE}`)
      .then((d) => !ignore && setData(d))
      .catch((err) => !ignore && setError(err instanceof Error ? err.message : 'Could not load this list'));
    return () => {
      ignore = true;
    };
  }, [path, page, retry]);

  return { data, error, retry: () => setRetry((n) => n + 1) };
}

// ---------------- Visits ----------------

interface VisitsPage extends PageInfo {
  visits: ProfileVisit[];
}

/** Every token of the patient, newest first. The doctor's notes are only in the list for the admin. */
export function VisitsTab({ patientId, onOpenReceipt }: { patientId: string; onOpenReceipt: (n: number) => void }) {
  const [page, setPage] = useState(1);
  const { data, error, retry } = usePagedList<VisitsPage>(`/patients/${patientId}/visits`, page);

  if (error) return <ErrorBanner message={error} onRetry={retry} />;
  if (!data) return <LoadingSkeleton lines={4} />;
  if (data.total === 0) return <EmptyState title="No visits yet" text="Tokens created for this patient will show here." />;

  return (
    <>
      <ul className="pp-list">
        {data.visits.map((v) => (
          <li key={v.id} className="pp-visit">
            <div className="pp-visit-head">
              <strong>{formatDay(v.date)}</strong>
              <span>Token #{v.tokenNumber}</span>
              <StatusBadge status={v.status} />
              <span className="muted">{v.doctor.name}</span>
              {v.startedAt && (
                <span className="muted">{formatClock(v.startedAt)} to {formatClock(v.completedAt)}</span>
              )}
            </div>
            <div className="pp-visit-meta">
              {v.bill ? (
                <button type="button" className="small secondary" onClick={() => onOpenReceipt(v.bill!.receiptNumber)}>
                  Receipt {v.bill.receipt} · {rupees(v.bill.amount)}
                </button>
              ) : v.status === 'cancelled' || v.status === 'no_show' ? (
                <span className="muted">No payment</span>
              ) : (
                <span className="muted">Not paid yet</span>
              )}
              {v.hasPrescription && <span className="pp-tag">Prescription written</span>}
            </div>
            {v.notes !== undefined &&
              (v.notes.trim() ? (
                <details className="pp-notes">
                  <summary>Doctor's notes</summary>
                  <p>{v.notes}</p>
                </details>
              ) : null)}
          </li>
        ))}
      </ul>
      <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPageChange={setPage} />
    </>
  );
}

// ---------------- Prescriptions (admin only) ----------------

interface PrescriptionsPage extends PageInfo {
  prescriptions: ProfilePrescription[];
}

export function PrescriptionsTab({ patientId }: { patientId: string }) {
  const [page, setPage] = useState(1);
  const { data, error, retry } = usePagedList<PrescriptionsPage>(`/patients/${patientId}/prescriptions`, page);

  if (error) return <ErrorBanner message={error} onRetry={retry} />;
  if (!data) return <LoadingSkeleton lines={4} />;
  if (data.total === 0) return <EmptyState title="No prescriptions yet" text="Prescriptions written by the doctor will show here." />;

  return (
    <>
      <ul className="pp-list">
        {data.prescriptions.map((rx) => (
          <li key={rx.id} className="pp-rx">
            <div className="pp-visit-head">
              <strong>{formatDay(rx.date)}</strong>
              {rx.tokenNumber !== null && <span>Token #{rx.tokenNumber}</span>}
              <span className="muted">{rx.doctor.name}</span>
            </div>
            {rx.items.length === 0 ? (
              <p className="muted">No medicines were written.</p>
            ) : (
              <div className="table-wrap">
                <table className="data-table pp-rx-table">
                  <caption className="sr-only">Medicines on {formatDay(rx.date)}</caption>
                  <thead>
                    <tr>
                      <th scope="col">Medicine</th>
                      <th scope="col">Dose</th>
                      <th scope="col">How often</th>
                      <th scope="col">Days</th>
                      <th scope="col">Instructions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rx.items.map((i, idx) => (
                      <tr key={idx}>
                        <td data-label="Medicine"><strong>{i.name}</strong></td>
                        <td data-label="Dose">{i.dose || '-'}</td>
                        <td data-label="How often">{i.frequency || '-'}</td>
                        <td data-label="Days">{i.days ?? '-'}</td>
                        <td data-label="Instructions">{i.instructions || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {rx.advice.trim() && (
              <p className="pp-advice"><b>Advice:</b> {rx.advice}</p>
            )}
          </li>
        ))}
      </ul>
      <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPageChange={setPage} />
    </>
  );
}

// ---------------- Payments ----------------

interface PaymentsPage extends PageInfo {
  payments: ProfilePayment[];
  totals: { payments: number; amount: number; discount: number };
}

export function PaymentsTab({ patientId, onOpenReceipt }: { patientId: string; onOpenReceipt: (n: number) => void }) {
  const [page, setPage] = useState(1);
  const { data, error, retry } = usePagedList<PaymentsPage>(`/patients/${patientId}/payments`, page);

  if (error) return <ErrorBanner message={error} onRetry={retry} />;
  if (!data) return <LoadingSkeleton lines={4} />;
  if (data.total === 0) return <EmptyState title="No payments yet" text="Receipts for this patient will show here." />;

  const columns: Column<ProfilePayment>[] = [
    { key: 'receipt', header: 'Receipt', render: (p) => <strong>{p.receipt}</strong> },
    { key: 'paid', header: 'Paid on', render: (p) => formatDateTime(p.paidAt) },
    { key: 'doctor', header: 'Doctor', render: (p) => <>{p.doctorName}{p.tokenNumber !== null && <span className="muted"> · Token #{p.tokenNumber}</span>}</> },
    { key: 'fee', header: 'Fee', render: (p) => rupees(p.fee) },
    { key: 'discount', header: 'Discount', render: (p) => (p.discount > 0 ? `- ${rupees(p.discount)}` : '-') },
    { key: 'amount', header: 'Paid', render: (p) => <strong>{rupees(p.amount)}</strong> },
    { key: 'method', header: 'Method', render: (p) => p.methodLabel },
    { key: 'view', header: 'Actions', render: (p) => <button type="button" className="small secondary" onClick={() => onOpenReceipt(p.receiptNumber)}>View receipt</button> },
  ];

  return (
    <>
      <p className="muted pp-totals">
        {data.totals.payments} {data.totals.payments === 1 ? 'payment' : 'payments'} · Total paid <strong>{rupees(data.totals.amount)}</strong>
        {data.totals.discount > 0 && <> · Discounts given {rupees(data.totals.discount)}</>}
      </p>
      <DataTable columns={columns} rows={data.payments} rowKey={(p) => String(p.receiptNumber)} caption="Payments and receipts" />
      <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPageChange={setPage} />
    </>
  );
}
