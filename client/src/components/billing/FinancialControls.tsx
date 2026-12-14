import { FormEvent, useEffect, useState } from 'react';
import { api, ApiError } from '../../api';
import { rupees } from '../../format';
import { FormField, useToast } from '../../ui';

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' });
const msg = (e: unknown) => e instanceof ApiError ? e.message : 'Could not complete the financial action';

export default function FinancialControls({ refreshKey, onChanged }: { refreshKey: number; onChanged: () => void }) {
  const toast = useToast();
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [cashDate, setCashDate] = useState(today());
  const [opening, setOpening] = useState('0');
  const [counted, setCounted] = useState('');
  const [position, setPosition] = useState<any>(null);
  const [ledger, setLedger] = useState<any>({ refunds: [], expenses: [], cashClosings: [] });
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [method, setMethod] = useState('cash');
  const [paymentId, setPaymentId] = useState('');
  const [reversalPaymentId, setReversalPaymentId] = useState('');
  const [refundAmount, setRefundAmount] = useState('');
  const [reason, setReason] = useState('');
  const [reversalReason, setReversalReason] = useState('');
  const [refundMethod, setRefundMethod] = useState('cash');
  const [busy, setBusy] = useState(false);
  const rangeError = !from || !to ? 'Choose both dates.' : from > to ? 'From date must not be after To date.' : '';

  useEffect(() => {
    if (rangeError) { setLedger({ refunds: [], expenses: [], cashClosings: [] }); return; }
    Promise.all([
      api<any>(`/billing/cash-position?date=${cashDate}&openingCash=${Number(opening) || 0}`),
      api<any>(`/billing/ledger?from=${from}&to=${to}`),
    ]).then(([p, l]) => { setPosition(p); setLedger(l); }).catch(e => toast.error(msg(e)));
  }, [from, to, cashDate, opening, refreshKey]);

  async function submit(e: FormEvent, kind: 'expense' | 'refund' | 'reversal' | 'close') {
    e.preventDefault(); setBusy(true);
    try {
      if (kind === 'expense') await api('/billing/expenses', { method: 'POST', body: { amount: Number(amount), category, description, method } });
      if (kind === 'refund') await api('/billing/refunds', { method: 'POST', body: { paymentId, amount: Number(refundAmount), reason, method: refundMethod } });
      if (kind === 'reversal') await api('/billing/reversals', { method: 'POST', body: { paymentId: reversalPaymentId, reason: reversalReason, method: refundMethod } });
      if (kind === 'close') await api('/billing/cash-close', { method: 'POST', body: { date: cashDate, openingCash: Number(opening), countedClosing: Number(counted), notes: '' } });
      toast.success(kind === 'close' ? 'Cash day closed' : 'Financial record saved');
      setAmount(''); setCategory(''); setDescription(''); setPaymentId(''); setReversalPaymentId(''); setRefundAmount(''); setReason(''); setReversalReason(''); setCounted(''); onChanged();
    } catch (err) { toast.error(msg(err)); } finally { setBusy(false); }
  }

  return <section className="card mt">
    <h2>Financial controls</h2>
    <p className="muted">Refunds, reversals, expenses and cash closing are restricted to clinic administrators. Original receipts and payments remain unchanged.</p>
    <div className="bill-two-col">
      <form onSubmit={e => submit(e, 'refund')}><h3>Refund payment</h3>
        <label>Payment ID <input required value={paymentId} onChange={e => setPaymentId(e.target.value)} placeholder="Payment ID from payment record" /></label>
        <label>Refund amount (Rs.) <input type="number" min="1" step="1" required value={refundAmount} onChange={e => setRefundAmount(e.target.value)} /></label>
        <label>Refund method <select value={refundMethod} onChange={e => setRefundMethod(e.target.value)}><option value="cash">Cash</option><option value="bank_transfer">Bank transfer</option><option value="easypaisa">Easypaisa</option><option value="jazzcash">JazzCash</option><option value="card">Card</option><option value="other">Other</option></select></label>
        <label>Reason <textarea required minLength={5} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} /></label>
        <button disabled={busy}>Record refund</button><p className="muted">Refund cannot exceed the original payment's remaining refundable balance.</p>
      </form>
      <form onSubmit={e => submit(e, 'reversal')}><h3>Reverse payment</h3>
        <label>Payment ID <input required value={reversalPaymentId} onChange={e => setReversalPaymentId(e.target.value)} /></label>
        <label>Refund / payout method <select value={refundMethod} onChange={e => setRefundMethod(e.target.value)}><option value="cash">Cash</option><option value="bank_transfer">Bank transfer</option><option value="easypaisa">Easypaisa</option><option value="jazzcash">JazzCash</option><option value="card">Card</option><option value="other">Other</option></select></label>
        <label>Reason <textarea required minLength={5} maxLength={500} value={reversalReason} onChange={e => setReversalReason(e.target.value)} /></label>
        <button disabled={busy}>Reverse full remaining payment</button><p className="muted">Creates a full-balance reversal record. It never edits or deletes the original payment.</p>
      </form>
      <form onSubmit={e => submit(e, 'expense')}><h3>Record clinic expense</h3>
        <label>Amount (Rs.) <input type="number" min="1" step="1" required value={amount} onChange={e => setAmount(e.target.value)} /></label>
        <label>Category <input required value={category} onChange={e => setCategory(e.target.value)} placeholder="Rent, supplies, utilities..." /></label>
        <label>Description <textarea required value={description} onChange={e => setDescription(e.target.value)} /></label>
        <label>Paid by <select value={method} onChange={e => setMethod(e.target.value)}><option value="cash">Cash</option><option value="bank_transfer">Bank transfer</option><option value="easypaisa">Easypaisa</option><option value="jazzcash">JazzCash</option><option value="card">Card</option><option value="other">Other</option></select></label>
        <button disabled={busy}>Save expense</button>
      </form>
      <form onSubmit={e => submit(e, 'close')}><h3>Daily cash closing</h3>
        <FormField label="Business date" htmlFor="cash-close-date"><input id="cash-close-date" type="date" required value={cashDate} onChange={e => setCashDate(e.target.value)} /></FormField>
        <label>Opening cash (Rs.) <input type="number" min="0" required value={opening} onChange={e => setOpening(e.target.value)} /></label>
        {position && <div className="muted"><p>Cash collections: {rupees(position.cashCollections)}</p><p>Cash refunds: {rupees(position.cashRefunds)}</p><p>Cash expenses: {rupees(position.cashExpenses)}</p><b>Expected closing: {rupees(position.expectedClosing)}</b></div>}
        <label>Counted closing cash (Rs.) <input type="number" min="0" required value={counted} onChange={e => setCounted(e.target.value)} /></label>
        {position?.closing ? <p>Closed. Counted: {rupees(position.closing.countedClosing)} · Variance: {rupees(position.closing.variance)}</p> : <button disabled={busy}>Close cash day</button>}
      </form>
    </div>
    <section className="mt" aria-labelledby="ledger-history-title"><div className="bill-section-head"><div><h3 id="ledger-history-title">Refund and expense history</h3><p className="muted">Choose a date range to review recorded financial adjustments.</p></div></div>
      <div className="range-bar no-print">
        <FormField label="From date" htmlFor="ledger-from" error={rangeError || undefined}><input id="ledger-from" type="date" value={from} max={today()} onChange={e => setFrom(e.target.value)} /></FormField>
        <FormField label="To date" htmlFor="ledger-to"><input id="ledger-to" type="date" value={to} max={today()} onChange={e => setTo(e.target.value)} /></FormField>
      </div>
      {rangeError && <p className="error" role="alert">{rangeError}</p>}
      <div className="bill-two-col mt"><div><h3>Refunds</h3>{ledger.refunds.length ? ledger.refunds.map((r: any) => <p key={r.id}>{r.kind} · Receipt #{r.receiptNumber ?? '—'} · {rupees(r.amount)} · {r.reason}</p>) : <p className="muted">No refunds in this range.</p>}</div>
      <div><h3>Expenses</h3>{ledger.expenses.length ? ledger.expenses.map((e: any) => <p key={e.id}>{e.category} · {rupees(e.amount)} · {e.method} · {e.description}</p>) : <p className="muted">No expenses in this range.</p>}</div></div>
    </section>
  </section>;
}
