import { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { ErrorBanner, LoadingSkeleton, PageHeader, useToast } from '../ui';
import '../billing.css';

interface Row {
  visitId: string;
  token: number;
  patient: string;
  doctor: string;
  bill: { receiptNumber: number; fee: number; discount: number; amount: number; method: string; paidAt: string; hasProof: boolean } | null;
  fee: number;
}
interface Day {
  date: string;
  clinic: { name: string; phone: string; address: string };
  income: number;
  rows: Row[];
}

const METHODS: Record<string, string> = { cash: 'Cash', online: 'Easypaisa / JazzCash', card: 'Card' };
const rs = (n: number) => `Rs ${n.toLocaleString('en-PK')}`;
/** Shrinks the picture so it is small enough to save. */
async function shrink(file: File) {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 1200 / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.75);
}
const message = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong');

export default function Billing() {
  const toast = useToast();
  const [day, setDay] = useState<Day | null>(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState<Record<string, { discount: string; method: string }>>({});
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<Row | null>(null);
  const [proofs, setProofs] = useState<Record<string, string>>({});
  const [shot, setShot] = useState('');

  const load = () => api<Day>('/billing/today').then(setDay).catch((e) => setError(message(e)));
  useEffect(() => {
    void load();
  }, []);

  async function collect(row: Row) {
    const f = form[row.visitId] ?? { discount: '', method: 'cash' };
    setBusy(true);
    setError('');
    try {
      const next = await api<Day>('/billing', {
        method: 'POST',
        body: { visitId: row.visitId, discount: Number(f.discount || 0), method: f.method, proof: f.method === 'cash' ? undefined : proofs[row.visitId] },
      });
      setDay(next);
      setReceipt(next.rows.find((r) => r.visitId === row.visitId) ?? null);
      toast.success('Fee collected');
    } catch (e) {
      setError(message(e));
      await api<Day>('/billing/today').then(setDay).catch(() => undefined);
    } finally {
      setBusy(false);
    }
  }

  async function pick(visitId: string, file?: File) {
    try {
      const data = file ? await shrink(file) : '';
      setProofs((p) => ({ ...p, [visitId]: data }));
    } catch {
      setError('Choose a picture file (JPG or PNG).');
    }
  }

  const view = (visitId: string) =>
    api<{ proof: string }>(`/billing/proof/${visitId}`).then((r) => setShot(r.proof)).catch((e) => setError(message(e)));

  return (
    <>
      <PageHeader title="Billing" />
      {error && <ErrorBanner message={error} />}
      {!day ? (
        !error && <LoadingSkeleton lines={4} />
      ) : (
        <>
          <p className="bill-summary">
            Income today: <strong>{rs(day.income)}</strong>.
          </p>
          {day.rows.length === 0 && <p>No tokens yet today.</p>}
          {day.rows.map((row) => {
            const f = form[row.visitId] ?? { discount: '', method: 'cash' };
            const set = (patch: Partial<typeof f>) => setForm({ ...form, [row.visitId]: { ...f, ...patch } });
            return (
              <div className="bill-row" key={row.visitId}>
                <span>
                  <strong>#{row.token} {row.patient}</strong>
                  <br />
                  {row.doctor}, fee {rs(row.fee)}
                </span>
                {row.bill ? (
                  <span className="bill-actions">
                    Paid {rs(row.bill.amount)}
                    {row.bill.hasProof && <button type="button" onClick={() => view(row.visitId)}>Screenshot</button>}
                    <button type="button" onClick={() => setReceipt(row)}>Receipt</button>
                  </span>
                ) : (
                  <span className="bill-actions">
                    <input type="number" min="0" placeholder="Discount" aria-label={`Discount for ${row.patient}`}
                      value={f.discount} onChange={(e) => set({ discount: e.target.value })} />
                    <select aria-label={`Payment method for ${row.patient}`} value={f.method}
                      onChange={(e) => set({ method: e.target.value })}>
                      {Object.entries(METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                    {f.method !== 'cash' && (
                      <label className="bill-upload">
                        {proofs[row.visitId] ? 'Screenshot added' : 'Upload screenshot'}
                        <input type="file" accept="image/*" onChange={(e) => pick(row.visitId, e.target.files?.[0])} />
                      </label>
                    )}
                    <button type="button" disabled={busy} onClick={() => collect(row)}>Collect fee</button>
                  </span>
                )}
              </div>
            );
          })}
          {receipt?.bill && (
            <div className="receipt">
              <h2>{day.clinic.name}</h2>
              <p className="receipt-sub">{[day.clinic.address, day.clinic.phone].filter(Boolean).join(' | ')}</p>
              <p className="receipt-title">PAYMENT RECEIPT</p>
              <dl>
                {[
                  ['Receipt no', `R-${String(receipt.bill.receiptNumber).padStart(5, '0')}`],
                  ['Date paid', new Date(receipt.bill.paidAt).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })],
                  ['Patient', receipt.patient],
                  ['Doctor', receipt.doctor],
                  ['Token', `#${receipt.token}`],
                  ['Consultation fee', rs(receipt.bill.fee)],
                  ['Discount', rs(receipt.bill.discount)],
                  ['Amount paid', rs(receipt.bill.amount)],
                  ['Paid by', METHODS[receipt.bill.method]],
                ].map(([label, value]) => (
                  <div key={label} className={label === 'Amount paid' ? 'strong' : undefined}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              <div className="receipt-foot">
                <p>Thank you! Please keep this receipt.</p>
                <div className="stamp">
                  <small>{day.clinic.name}</small>
                  <b>PAID</b>
                  <small>{new Date(receipt.bill.paidAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</small>
                </div>
              </div>
              <div className="receipt-buttons">
                <button type="button" onClick={() => window.print()}>Print / Save as PDF</button>
                <button type="button" onClick={() => setReceipt(null)}>Close</button>
              </div>
            </div>
          )}
          {shot && (
            <div className="receipt">
              <img src={shot} alt="Payment screenshot" />
              <div className="receipt-buttons">
                <button type="button" onClick={() => setShot('')}>Close</button>
              </div>
            </div>
          )}
        </>
      )}
    </>
  );
}
