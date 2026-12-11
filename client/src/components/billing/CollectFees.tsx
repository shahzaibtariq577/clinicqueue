import { useEffect, useState } from 'react';
import { api, ApiError } from '../../api';
import { rupees } from '../../format';
import { EmptyState, ErrorBanner, LoadingSkeleton, useToast } from '../../ui';
import '../../billing.css';
import { METHOD_CHOICES, PayMethod } from './billingTypes';

interface Row {
  visitId: string;
  token: number;
  patient: string;
  doctor: string;
  fee: number;
  bill: { receiptNumber: number; fee: number; discount: number; amount: number; method: PayMethod; paidAt: string; hasProof: boolean } | null;
}
interface Day {
  date: string;
  income: number;
  rows: Row[];
}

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

interface Props {
  /** Open a receipt (by number). */
  onReceipt: (receiptNumber: number) => void;
  /** Called after a fee was collected, so the dashboard numbers can refresh. */
  onCollected: () => void;
}

/** Today's tokens. The receptionist collects the FULL fee here; the patient reaches the doctor only after paying. */
export default function CollectFees({ onReceipt, onCollected }: Props) {
  const toast = useToast();
  const [day, setDay] = useState<Day | null>(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState<Record<string, { discount: string; method: PayMethod }>>({});
  const [busy, setBusy] = useState(false);
  const [proofs, setProofs] = useState<Record<string, string>>({});
  const [shot, setShot] = useState('');

  const load = () => api<Day>('/billing/today').then(setDay).catch((e) => setError(message(e)));
  useEffect(() => {
    void load();
  }, []);

  async function collect(row: Row) {
    const f = form[row.visitId] ?? { discount: '', method: 'cash' as PayMethod };
    setBusy(true);
    setError('');
    try {
      const next = await api<Day>('/billing', {
        method: 'POST',
        body: { visitId: row.visitId, discount: Number(f.discount || 0), method: f.method, proof: f.method === 'cash' ? undefined : proofs[row.visitId] },
      });
      setDay(next);
      const paid = next.rows.find((r) => r.visitId === row.visitId)?.bill;
      toast.success('Fee collected. The patient can now go to the doctor.');
      if (paid) onReceipt(paid.receiptNumber);
      onCollected();
    } catch (e) {
      setError(message(e));
      await load();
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

  const waiting = day ? day.rows.filter((r) => !r.bill).length : 0;

  return (
    <section className="card bill-collect" aria-labelledby="collect-title">
      <div className="bill-section-head">
        <h2 id="collect-title">Collect fees</h2>
        {day && (
          <span className="muted">
            {waiting === 0 ? 'Everyone has paid' : `${waiting} waiting to pay`}
          </span>
        )}
      </div>
      <p className="muted">The full fee is paid before the checkup. A patient reaches the doctor only after paying.</p>

      {error && <ErrorBanner message={error} onRetry={() => { setError(''); void load(); }} />}
      {!day && !error && <LoadingSkeleton lines={3} />}
      {day && day.rows.length === 0 && <EmptyState title="No tokens yet today" text="Tokens made at the Queue page appear here." />}

      {day?.rows.map((row) => {
        const f = form[row.visitId] ?? { discount: '', method: 'cash' as PayMethod };
        const set = (patch: Partial<typeof f>) => setForm({ ...form, [row.visitId]: { ...f, ...patch } });
        return (
          <div className="bill-row" key={row.visitId}>
            <span>
              <strong>#{row.token} {row.patient}</strong>
              <br />
              <span className="muted">{row.doctor}, fee {rupees(row.bill ? row.bill.fee : row.fee)}</span>
            </span>
            {row.bill ? (
              <span className="bill-actions">
                <span className="pay-status paid">Paid {rupees(row.bill.amount)}</span>
                {row.bill.hasProof && <button type="button" className="small secondary" onClick={() => view(row.visitId)}>Screenshot</button>}
                <button type="button" className="small secondary" onClick={() => onReceipt(row.bill!.receiptNumber)}>Receipt</button>
              </span>
            ) : (
              <span className="bill-actions">
                <input type="number" min="0" placeholder="Discount" aria-label={`Discount for ${row.patient}`}
                  value={f.discount} onChange={(e) => set({ discount: e.target.value })} />
                <select aria-label={`Payment method for ${row.patient}`} value={f.method}
                  onChange={(e) => set({ method: e.target.value as PayMethod })}>
                  {METHOD_CHOICES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                </select>
                {f.method !== 'cash' && (
                  <label className="bill-upload">
                    {proofs[row.visitId] ? 'Screenshot added' : 'Add screenshot (optional)'}
                    <input type="file" accept="image/*" onChange={(e) => pick(row.visitId, e.target.files?.[0])} />
                  </label>
                )}
                <button type="button" disabled={busy} onClick={() => collect(row)}>Collect fee</button>
              </span>
            )}
          </div>
        );
      })}

      {shot && (
        <div className="receipt">
          <img src={shot} alt="Payment screenshot" />
          <div className="receipt-buttons">
            <button type="button" onClick={() => setShot('')}>Close</button>
          </div>
        </div>
      )}
    </section>
  );
}

