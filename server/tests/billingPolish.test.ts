import { NEW_PAY_METHODS } from '../src/models/Bill';
import { PaymentRecord, dailyTotals, matchesSearch } from '../src/services/billingReport.service';

const r = { receiptNumber: 12, token: 3, patientName: 'Ali Raza', patientPhone: '923001234567' } as PaymentRecord;

describe('Billing polish', () => {
  it('searches by name, phone, receipt and token', () => {
    for (const q of ['ali', '0300123', '923001', 'R-00012', '12', '#3', '3']) expect(matchesSearch(r, q)).toBe(true);
    for (const q of ['sara', '#12', 'R-3', '0311999']) expect(matchesSearch(r, q)).toBe(false);
  });

  it('adds up each day of the range', () => {
    const records = [{ date: '2026-12-01', amount: 100 }, { date: '2026-12-01', amount: 50 }, { date: '2026-12-03', amount: 70 }];
    expect(dailyTotals(records, '2026-12-01', '2026-12-03').map((d) => d.collection)).toEqual([150, 0, 70]);
    expect(dailyTotals([], '2026-12-01', '2026-12-03')).toEqual([]);
  });

  it('does not offer the old wallet value for new payments', () => {
    expect(NEW_PAY_METHODS).not.toContain('online');
    expect(NEW_PAY_METHODS).toEqual(expect.arrayContaining(['easypaisa', 'jazzcash']));
  });
});
