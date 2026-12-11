import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { formatDay } from '../format';
import { ErrorBanner, useToast } from '../ui';
import '../billing.css';
import '../prescription.css';

export interface PrescriptionItem {
  name: string;
  dose: string;
  frequency: string;
  days: number | null;
  instructions: string;
}

/** GET/PUT /prescriptions/visit/:id: the saved prescription (or null) plus everything the print sheet needs. */
export interface PrescriptionData {
  visitId: string;
  date: string;
  tokenNumber: number;
  clinic: { name: string; phone: string; address: string };
  patient: { name: string; age: number | null; gender: string | null };
  doctor: { name: string; speciality: string | null };
  prescription: { items: PrescriptionItem[]; advice: string; updatedAt: string } | null;
}

// The form keeps everything as text. "days" becomes a number only when saving.
interface Row {
  name: string;
  dose: string;
  frequency: string;
  days: string;
  instructions: string;
}
const emptyRow = (): Row => ({ name: '', dose: '', frequency: '', days: '', instructions: '' });
const toRows = (items: PrescriptionItem[] | undefined): Row[] =>
  items && items.length > 0
    ? items.map((i) => ({ name: i.name, dose: i.dose, frequency: i.frequency, days: i.days === null ? '' : String(i.days), instructions: i.instructions }))
    : [emptyRow()];

const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');

interface Props {
  visitId: string;
  /** Tells the page when there are unsaved changes (so it can warn before switching patient). */
  onDirtyChange?: (dirty: boolean) => void;
}

/**
 * Doctor only. Add medicines for one visit, save, and print.
 * The page shows this only while the visit is in consultation or done (the server checks it too).
 */
export default function PrescriptionPanel({ visitId, onDirtyChange }: Props) {
  const toast = useToast();
  const [data, setData] = useState<PrescriptionData | null>(null);
  const [rows, setRows] = useState<Row[]>([emptyRow()]);
  const [advice, setAdvice] = useState('');
  const [saved, setSaved] = useState('');
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [printing, setPrinting] = useState(false);

  const snapshot = (r: Row[], a: string) => JSON.stringify([r, a]);
  const dirty = data !== null && snapshot(rows, advice) !== saved;

  const apply = (d: PrescriptionData) => {
    const r = toRows(d.prescription?.items);
    const a = d.prescription?.advice ?? '';
    setData(d);
    setRows(r);
    setAdvice(a);
    setSaved(snapshot(r, a));
  };

  useEffect(() => {
    let ignore = false;
    api<PrescriptionData>(`/prescriptions/visit/${visitId}`)
      .then((d) => !ignore && apply(d))
      .catch((e) => !ignore && setLoadError(message(e)));
    return () => {
      ignore = true;
    };
  }, [visitId]);

  const onDirty = useRef(onDirtyChange);
  onDirty.current = onDirtyChange;
  useEffect(() => {
    onDirty.current?.(dirty);
  }, [dirty]);
  // When the panel goes away (another patient), it is no longer dirty.
  useEffect(() => () => onDirty.current?.(false), []);

  const change = (i: number, patch: Partial<Row>) => setRows((r) => r.map((row, n) => (n === i ? { ...row, ...patch } : row)));
  const remove = (i: number) => setRows((r) => (r.length === 1 ? [emptyRow()] : r.filter((_, n) => n !== i)));

  async function save() {
    setError('');
    const filled = rows.filter((r) => r.name.trim() || r.dose.trim() || r.frequency.trim() || r.days.trim() || r.instructions.trim());
    if (filled.length === 0) return setError('Add at least one medicine.');
    if (filled.some((r) => !r.name.trim())) return setError('Every medicine needs a name.');
    if (filled.some((r) => r.days.trim() !== '' && (!Number.isInteger(Number(r.days)) || Number(r.days) < 1 || Number(r.days) > 365))) {
      return setError('Days must be a whole number from 1 to 365.');
    }
    setBusy(true);
    try {
      const d = await api<PrescriptionData>(`/prescriptions/visit/${visitId}`, {
        method: 'PUT',
        body: {
          items: filled.map((r) => ({
            name: r.name.trim(),
            dose: r.dose.trim(),
            frequency: r.frequency.trim(),
            days: r.days.trim() === '' ? null : Number(r.days),
            instructions: r.instructions.trim(),
          })),
          advice: advice.trim(),
        },
      });
      apply(d);
      toast.success('Prescription saved.');
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  if (loadError) return <ErrorBanner message={loadError} />;
  if (!data) return <p className="muted">Loading prescription...</p>;

  const rx = data.prescription;
  const age = data.patient.age === null ? '' : `${data.patient.age} yrs`;
  const gender = data.patient.gender ? data.patient.gender[0].toUpperCase() + data.patient.gender.slice(1) : '';

  return (
    <div className="rx-panel">
      <h3>Prescription</h3>
      {error && <ErrorBanner message={error} />}

      {rows.map((row, i) => (
        <div className="rx-row" key={i}>
          <input className="rx-name" placeholder="Medicine (e.g. Paracetamol)" aria-label={`Medicine ${i + 1} name`} maxLength={100}
            value={row.name} onChange={(e) => change(i, { name: e.target.value })} />
          <input placeholder="Dose (500mg)" aria-label={`Medicine ${i + 1} dose`} maxLength={50}
            value={row.dose} onChange={(e) => change(i, { dose: e.target.value })} />
          <input placeholder="How often (1+0+1)" aria-label={`Medicine ${i + 1} how often`} maxLength={50}
            value={row.frequency} onChange={(e) => change(i, { frequency: e.target.value })} />
          <input type="number" min={1} max={365} placeholder="Days" aria-label={`Medicine ${i + 1} days`}
            value={row.days} onChange={(e) => change(i, { days: e.target.value })} />
          <input className="rx-note" placeholder="Note (after meals)" aria-label={`Medicine ${i + 1} note`} maxLength={200}
            value={row.instructions} onChange={(e) => change(i, { instructions: e.target.value })} />
          <button type="button" className="small secondary" aria-label={`Remove medicine ${i + 1}`} onClick={() => remove(i)}>Remove</button>
        </div>
      ))}
      {rows.length < 20 && (
        <button type="button" className="small secondary" onClick={() => setRows((r) => [...r, emptyRow()])}>+ Add medicine</button>
      )}

      <label htmlFor="rx-advice">Advice <span className="opt">(optional)</span></label>
      <textarea id="rx-advice" className="rx-advice" maxLength={1000} placeholder="Rest, drink water, come back after 3 days..."
        value={advice} onChange={(e) => setAdvice(e.target.value)} />

      <div className="notes-row">
        <button type="button" className="small" disabled={busy || !dirty} onClick={save}>Save prescription</button>
        <button type="button" className="small secondary" disabled={busy || !rx || dirty} onClick={() => setPrinting(true)}>Print</button>
        {dirty && <span className="muted">Not saved yet</span>}
        {!dirty && !rx && <span className="muted">Save it first, then print.</span>}
      </div>

      {printing && rx && (
        <div className="receipt rx">
          <h2>{data.clinic.name}</h2>
          <p className="receipt-sub">{[data.clinic.address, data.clinic.phone].filter(Boolean).join(' | ')}</p>
          <p className="receipt-title">Prescription</p>
          <dl>
            {[
              ['Patient', [data.patient.name, age, gender].filter(Boolean).join(', ')],
              ['Date', formatDay(data.date)],
              ['Token', `#${data.tokenNumber}`],
              ['Doctor', [data.doctor.name, data.doctor.speciality].filter(Boolean).join(' - ')],
            ].map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <p className="rx-mark">Rx</p>
          <ol className="rx-list">
            {rx.items.map((m, i) => (
              <li key={i}>
                <b>{m.name}</b>
                {m.dose && ` ${m.dose}`}
                <div className="rx-detail">
                  {[m.frequency, m.days ? `for ${m.days} day${m.days === 1 ? '' : 's'}` : '', m.instructions].filter(Boolean).join(' · ')}
                </div>
              </li>
            ))}
          </ol>
          {rx.advice && (
            <p className="rx-advice-print"><b>Advice:</b> {rx.advice}</p>
          )}
          <div className="rx-sign">
            <span>{data.doctor.name}</span>
          </div>
          <div className="receipt-buttons">
            <button type="button" onClick={() => window.print()}>Print / Save as PDF</button>
            <button type="button" onClick={() => setPrinting(false)}>Close</button>
          </div>
        </div>
      )}
    </div>
  );
}
