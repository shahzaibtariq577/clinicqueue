import { resolveRange } from '../src/utils/billingRange';
import { paymentsToCsv, PaymentRecord, summarizePayments } from '../src/services/billingReport.service';
import { PdfDocument } from '../src/utils/pdf';

// "Friday 11 Dec 2026, 16:48" in Pakistan time (UTC+5) is 11:48 UTC.
const FRIDAY = new Date('2026-12-11T11:48:00Z');

describe('date filters (clinic-local days)', () => {
  it('9. resolves every preset', () => {
    expect(resolveRange({ range: 'today' }, FRIDAY)).toMatchObject({ from: '2026-12-11', to: '2026-12-11' });
    expect(resolveRange({ range: 'yesterday' }, FRIDAY)).toMatchObject({ from: '2026-12-10', to: '2026-12-10' });
    // the week starts on Monday 7 Dec
    expect(resolveRange({ range: 'this_week' }, FRIDAY)).toMatchObject({ from: '2026-12-07', to: '2026-12-11' });
    expect(resolveRange({ range: 'this_month' }, FRIDAY)).toMatchObject({ from: '2026-12-01', to: '2026-12-11', fileLabel: '2026-12' });
    expect(resolveRange({ range: 'all' }, FRIDAY)).toMatchObject({ from: null, to: null });
    expect(resolveRange({ range: 'custom', from: '2026-11-30', to: '2026-12-02' }, FRIDAY)).toMatchObject({
      from: '2026-11-30',
      to: '2026-12-02',
    });
  });

  it('week of a Sunday and of a Monday', () => {
    expect(resolveRange({ range: 'this_week' }, new Date('2026-12-13T08:00:00Z'))).toMatchObject({ from: '2026-12-07' });
    expect(resolveRange({ range: 'this_week' }, new Date('2026-12-07T08:00:00Z'))).toMatchObject({ from: '2026-12-07' });
  });

  it('uses Pakistan time at midnight, not UTC', () => {
    // 20:30 UTC on 10 Dec is already 01:30 on 11 Dec in Pakistan.
    expect(resolveRange({ range: 'today' }, new Date('2026-12-10T20:30:00Z'))).toMatchObject({ from: '2026-12-11' });
    // 18:59 UTC on 10 Dec is still 23:59 on 10 Dec in Pakistan.
    expect(resolveRange({ range: 'today' }, new Date('2026-12-10T18:59:00Z'))).toMatchObject({ from: '2026-12-10' });
  });

  it('refuses bad custom ranges', () => {
    expect(() => resolveRange({ range: 'custom' }, FRIDAY)).toThrow();
    expect(() => resolveRange({ range: 'custom', from: '2026-02-31', to: '2026-03-01' }, FRIDAY)).toThrow();
    expect(() => resolveRange({ range: 'custom', from: '2026-12-05', to: '2026-12-01' }, FRIDAY)).toThrow();
  });
});

const rec = (o: Partial<PaymentRecord>): PaymentRecord => ({
  paymentId: 'p1',
  receiptNumber: 1,
  receipt: 'R-00001',
  visitId: 'v',
  date: '2026-12-11',
  paidAt: new Date('2026-12-11T05:00:00Z'),
  patientName: 'Patient',
  patientPhone: '923001234567',
  doctorId: 'd1',
  doctorName: 'Dr Ahmed',
  token: 1,
  fee: 1500,
  discount: 0,
  amount: 1500,
  method: 'cash',
  status: 'Paid',
  ...o,
});

describe('collection maths', () => {
  it('7+8. totals, average fee and doctor-wise collection', () => {
    const s = summarizePayments([
      rec({ doctorId: 'a', doctorName: 'Dr Ahmed', fee: 1500, amount: 1500 }),
      rec({ doctorId: 'a', doctorName: 'Dr Ahmed', fee: 1500, amount: 1300, discount: 200, method: 'card' }),
      rec({ doctorId: 'b', doctorName: 'Dr Khalid', fee: 2000, amount: 2000, method: 'bank_transfer' }),
    ]);
    expect(s.collection).toBe(4800);
    expect(s.payments).toBe(3);
    expect(s.averageFee).toBe(1667); // (1500 + 1500 + 2000) / 3 uses the consultation fee, not the amount paid
    expect(s.byDoctor).toEqual([
      { doctorId: 'a', doctorName: 'Dr Ahmed', patients: 2, collection: 2800 },
      { doctorId: 'b', doctorName: 'Dr Khalid', patients: 1, collection: 2000 },
    ]);
    expect(s.byMethod.map((m) => [m.method, m.collection])).toEqual([
      ['bank_transfer', 2000],
      ['cash', 1500],
      ['card', 1300],
    ]);
  });

  it('an empty range gives zeros, not errors', () => {
    expect(summarizePayments([])).toMatchObject({ collection: 0, payments: 0, averageFee: 0, byDoctor: [], byMethod: [] });
  });
});

describe('CSV text', () => {
  it('10. escapes commas, quotes and formulas, and starts with a BOM and the headings', () => {
    const csv = paymentsToCsv([rec({ patientName: 'Ali, "Bhai"', doctorName: '=HACK()' })]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const lines = csv.slice(1).split('\r\n');
    expect(lines[0]).toBe(
      'Receipt Number,Patient Name,Patient Phone,Doctor Name,Token/Visit Number,Payment Date,Consultation Fee,Amount Paid,Payment Method,Payment Status'
    );
    expect(lines[1]).toBe('R-00001,"Ali, ""Bhai""",0300-1234567,\'=HACK(),1,2026-12-11 10:00,1500,1500,Cash,Paid');
  });
});

describe('PDF writer', () => {
  it('11. makes a valid PDF skeleton', () => {
    const doc = new PdfDocument(842, 595);
    const p = doc.addPage();
    doc.text(p, 10, 20, 'Hello (world) \\ test');
    const buf = doc.toBuffer();
    const text = buf.toString('latin1');
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(text).toContain('Hello \\(world\\) \\\\ test');
    expect(text).toContain('/Count 1');
  });
});
