import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, ApiError, downloadFile } from '../../api';
import { useAuth } from '../../AuthContext';
import { formatDateTime, rupees } from '../../format';
import { Column, DataTable, FormField, Pagination, StatCard, useToast } from '../../ui';
import '../../billing.css';
import { useDebounced } from '../../hooks/useDebounced';
import { PaymentRow, PaymentsPage, RANGE_CHOICES, RangePreset, Summary } from './billingTypes';

const todayInPakistan = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' });
const message = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong');

interface Props {
  onReceipt: (receiptNumber: number) => void;
  /** Changes whenever a payment was collected, so the numbers reload. */
  refreshKey: number;
  mode?: 'all' | 'overview' | 'transactions';
}

/** Admin only: summary cards, doctor-wise collection, method summary, payment table and exports. */
export default function FinancialOverview({ onReceipt, refreshKey, mode = 'all' }: Props) {
  const { clinic } = useAuth();
  const toast = useToast();

  const [preset, setPreset] = useState<RangePreset>(mode === 'transactions' ? 'all' : 'today');
  const [from, setFrom] = useState(todayInPakistan());
  const [to, setTo] = useState(todayInPakistan());
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const query_q = useDebounced(search.trim(), 350);

  const [summary, setSummary] = useState<Summary | null>(null);
  const [payments, setPayments] = useState<PaymentsPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState<'csv' | 'pdf' | 'ledger' | null>(null);

  // The query that goes to every request, so cards, tables and exports always match the filter.
  const rangeError =
    preset !== 'custom' ? '' : !from || !to ? 'Pick both dates.' : from > to ? 'The start date must not be after the end date.' : '';
  const query = useMemo(
    () => (preset === 'custom' ? `range=custom&from=${from}&to=${to}` : `range=${preset}`),
    [preset, from, to]
  );

  const load = useCallback(async () => {
    if (rangeError) return;
    setLoading(true);
    try {
      const [s, p] = await Promise.all([
        api<Summary>(`/billing/summary?${query}`),
        api<PaymentsPage>(`/billing/payments?${query}&page=${page}&q=${encodeURIComponent(query_q)}`),
      ]);
      setSummary(s);
      setPayments(p);
      setError('');
    } catch (e) {
      setError(message(e));
    } finally {
      setLoading(false);
    }
  }, [query, page, query_q, rangeError, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    void load();
  }, [load]);

  const choose = (next: RangePreset) => {
    setPreset(next);
    setPage(1);
  };

  async function exportFile(kind: 'csv' | 'pdf' | 'ledger') {
    if (!summary) return;
    setExporting(kind);
    try {
      const clinicName = (clinic?.name ?? '').replace(/[^A-Za-z0-9]/g, '') || 'Clinic';
      if (kind === 'csv') {
        await downloadFile(`/billing/export.csv?${query}`, `${clinicName}_Billing_${summary.range.fileLabel}.csv`);
      } else if (kind === 'ledger') {
        await downloadFile(`/billing/financial-export.csv?${query}`, `${clinicName}_Financial_Ledger_${summary.range.fileLabel}.csv`);
      } else {
        await downloadFile(`/billing/report.pdf?${query}`, `${clinicName}_Billing_Report_${summary.range.fileLabel}.pdf`);
      }
    } catch (e) {
      toast.error(message(e));
    } finally {
      setExporting(null);
    }
  }

  const known = summary !== null;
  const show = (v: string | number) => (known ? v : '–');

  const doctorColumns: Column<Summary['byDoctor'][number]>[] = [
    { key: 'doctor', header: 'Doctor', render: (d) => <b>{d.doctorName}</b> },
    { key: 'patients', header: 'Patients', className: 'num', render: (d) => d.patients },
    { key: 'collection', header: 'Collection', className: 'num', render: (d) => rupees(d.collection) },
  ];
  const methodColumns: Column<Summary['byMethod'][number]>[] = [
    { key: 'method', header: 'Method', render: (m) => <b>{m.label}</b> },
    { key: 'payments', header: 'Payments', className: 'num', render: (m) => m.payments },
    { key: 'collection', header: 'Collection', className: 'num', render: (m) => rupees(m.collection) },
  ];
  const paymentColumns: Column<PaymentRow>[] = [
    { key: 'receipt', header: 'Receipt', render: (r) => <><b>{r.receipt}</b><small style={{display:'block',maxWidth:180,overflowWrap:'anywhere'}} title={r.paymentId}>Payment ID: {r.paymentId}</small></> },
    { key: 'patient', header: 'Patient', render: (r) => r.patientName },
    { key: 'doctor', header: 'Doctor', render: (r) => r.doctorName },
    { key: 'token', header: 'Token', className: 'num', render: (r) => `#${r.token}` },
    { key: 'date', header: 'Date and time', render: (r) => formatDateTime(r.paidAt) },
    { key: 'fee', header: 'Consultation fee', className: 'num', render: (r) => rupees(r.fee) },
    { key: 'paid', header: 'Amount paid', className: 'num', render: (r) => rupees(r.amount) },
    { key: 'method', header: 'Method', render: (r) => r.methodLabel },
    { key: 'status', header: 'Status', render: (r) => <span className="pay-status paid">{r.status}</span> },
    {
      key: 'action',
      header: 'Receipt',
      render: (r) => <button type="button" className="small secondary" onClick={() => onReceipt(r.receiptNumber)}>View receipt</button>,
    },
  ];

  return (
    <>
      {mode !== 'transactions' && <div className="stat-grid bill-stats">
        <StatCard label="Today's collection" value={show(summary ? rupees(summary.cards.todayCollection) : '')} tone="success" />
        <StatCard label="This month's collection" value={show(summary ? rupees(summary.cards.monthCollection) : '')} />
        <StatCard label="Payments today" value={show(summary ? summary.cards.paymentsToday : '')} />
        <StatCard
          label="Average consultation fee"
          value={show(summary ? rupees(summary.cards.averageFee) : '')}
          hint={summary ? `For: ${summary.range.label}` : undefined}
        />
      </div>}

      {mode !== 'transactions' && <section className="card" aria-labelledby="period-title">
        <div className="bill-section-head">
          <h2 id="period-title">Financial report</h2>
          <div className="row-actions no-print">
            <button type="button" className="small secondary" onClick={() => exportFile('csv')} disabled={!known || exporting !== null || !!rangeError}>
              {exporting === 'csv' ? 'Preparing...' : 'Export CSV'}
            </button>
            <button type="button" className="small secondary" onClick={() => exportFile('ledger')} disabled={!known || exporting !== null || !!rangeError}>
              {exporting === 'ledger' ? 'Preparing...' : 'Export financial ledger'}
            </button>
            <button type="button" className="small secondary" onClick={() => exportFile('pdf')} disabled={!known || exporting !== null || !!rangeError}>
              {exporting === 'pdf' ? 'Preparing...' : 'Download PDF report'}
            </button>
          </div>
        </div>

        <div className="bill-filters no-print" role="group" aria-label="Date range">
          {RANGE_CHOICES.map((c) => (
            <button
              key={c.value}
              type="button"
              className={`small chip ${preset === c.value ? 'on' : 'secondary'}`}
              aria-pressed={preset === c.value}
              onClick={() => choose(c.value)}
            >
              {c.label}
            </button>
          ))}
        </div>

        {preset === 'custom' && (
          <div className="range-bar no-print">
            <FormField label="From date" htmlFor="bill-from" error={rangeError || undefined}>
              <input type="date" value={from} max={todayInPakistan()} onChange={(e) => { setFrom(e.target.value); setPage(1); }} />
            </FormField>
            <FormField label="To date" htmlFor="bill-to">
              <input type="date" value={to} max={todayInPakistan()} onChange={(e) => { setTo(e.target.value); setPage(1); }} />
            </FormField>
          </div>
        )}

        {summary && !error && (
          <p className="bill-period">
            <b>{summary.range.label}</b>: Gross: {rupees(summary.selected.grossCollections)} · Refunds: {rupees(summary.selected.totalRefunds)} · Net collections: {rupees(summary.selected.netCollections)} · Expenses: {rupees(summary.selected.totalExpenses)} · Net after expenses: {rupees(summary.selected.netAfterExpenses)}.
          </p>
        )}

        {summary && !error && summary.daily.length > 0 && (
          <figure className="bill-chart">
            <figcaption>Daily collection{summary.daily.length === 62 ? ' (last 62 days of this range)' : ''}</figcaption>
            <div className="bill-bars">
              {summary.daily.map((d) => {
                const max = Math.max(1, ...summary.daily.map((x) => x.collection));
                const text = `${d.date.slice(8)}/${d.date.slice(5, 7)}`;
                return (
                  <div key={d.date} className="bill-bar" title={`${text}: ${rupees(d.collection)}`} aria-label={`${text}: ${rupees(d.collection)}`} role="img">
                    <span className="bill-bar-track"><i style={{ height: `${(d.collection / max) * 100}%` }} /></span>
                    <small>{text}</small>
                  </div>
                );
              })}
            </div>
            <p className="muted">Highest day: {rupees(Math.max(...summary.daily.map((x) => x.collection)))}</p>
          </figure>
        )}

        <div className="bill-two-col">
          <div>
            <h3>Doctor-wise collection</h3>
            <DataTable
              columns={doctorColumns}
              rows={summary?.byDoctor ?? []}
              rowKey={(d) => d.doctorId}
              loading={loading}
              error={error}
              onRetry={load}
              caption="Collection for each doctor"
              empty={{ title: 'No payments in this range' }}
            />
          </div>
          <div>
            <h3>Payment methods</h3>
            <DataTable
              columns={methodColumns}
              rows={summary?.byMethod ?? []}
              rowKey={(m) => m.method}
              loading={loading}
              error={error}
              onRetry={load}
              caption="Collection for each payment method"
              empty={{ title: 'No payments in this range' }}
            />
          </div>
        </div>
      </section>}

      {mode !== 'overview' && <section className="card mt" aria-labelledby="tx-title">
        <div className="bill-section-head">
          <h2 id="tx-title">Payments</h2>
          {payments && <span className="muted">{payments.total} {query_q ? 'found' : 'in this range'}</span>}
        </div>
        <div className="bill-filters no-print" role="group" aria-label="Transaction date range">
          {RANGE_CHOICES.map((c) => (
            <button key={c.value} type="button" className={`small chip ${preset === c.value ? 'on' : 'secondary'}`}
              aria-pressed={preset === c.value} onClick={() => choose(c.value)}>{c.label}</button>
          ))}
        </div>
        {preset === 'custom' && <div className="range-bar no-print">
          <FormField label="From date" htmlFor="tx-from" error={rangeError || undefined}>
            <input id="tx-from" type="date" value={from} max={todayInPakistan()} onChange={(e) => { setFrom(e.target.value); setPage(1); }} />
          </FormField>
          <FormField label="To date" htmlFor="tx-to">
            <input id="tx-to" type="date" value={to} max={todayInPakistan()} onChange={(e) => { setTo(e.target.value); setPage(1); }} />
          </FormField>
        </div>}
        {rangeError && <p className="error" role="alert">{rangeError}</p>}
        <div className="bill-search no-print">
          <input type="search" aria-label="Search payments" placeholder="Search name, phone, receipt (R-00012) or token (#3)"
            value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
          <small className="muted">Searches the selected date range. Use “All records” to find older receipts.</small>
        </div>
        <DataTable
          columns={paymentColumns}
          rows={payments?.rows ?? []}
          rowKey={(r) => String(r.receiptNumber)}
          loading={loading}
          error={error}
          onRetry={load}
          caption="Payment transactions"
          empty={{ title: query_q ? 'No matching payment' : 'No payments in this range', text: 'Try another search or date range.' }}
        />
        {payments && (
          <Pagination page={payments.page} pageSize={payments.pageSize} total={payments.total} onPageChange={setPage} />
        )}
      </section>}
    </>
  );
}
