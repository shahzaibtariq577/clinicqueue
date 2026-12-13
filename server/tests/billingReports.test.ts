import { Types } from 'mongoose';
import request from 'supertest';
import { app } from '../src/app';
import { Bill } from '../src/models/Bill';
import { Visit } from '../src/models/Visit';
import { addDays, todayString } from '../src/utils/date';
import { bearer, createStaff, registerClinic } from './helpers';
import { createUnpaidVisit, newPatient, setStatus } from './phase2helpers';

const today = todayString();
const monthStart = `${today.slice(0, 7)}-01`;
const yesterday = addDays(today, -1);
// Two days before this month started, so it is never the same day as "yesterday" (even on the 1st).
const lastMonthDay = addDays(monthStart, -2);

const api = {
  get: (token: string, path: string) => request(app).get(`/api/billing${path}`).set(bearer(token)),
  pay: (token: string, visitId: string, extra: object = {}) =>
    request(app).post('/api/billing').set(bearer(token)).send({ visitId, method: 'cash', ...extra }),
  setFee: (token: string, id: string, fee: number) =>
    request(app).patch(`/api/users/${id}`).set(bearer(token)).send({ fee }),
};

const binary = (res: request.Response, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

/**
 * One clinic: admin, receptionist, Dr A (fee 1500) and Dr B (fee 2000).
 * Today: A cash 1500, A bank transfer 1500 (patient name has a comma and quotes), B card 2000.
 * Older (written straight to the database so we can pick the day): yesterday A 1500, last month B 2000.
 */
async function seed() {
  const admin = await registerClinic();
  const reception = await createStaff(admin.token, 'receptionist');
  const docA = await createStaff(admin.token, 'doctor', { name: 'Dr Ahmed' });
  const docB = await createStaff(admin.token, 'doctor', { name: 'Dr Khalid' });
  await api.setFee(admin.token, docA.id, 1500);
  await api.setFee(admin.token, docB.id, 2000);

  const visit = async (doctorId: string, patientName?: string) => {
    const p = await newPatient(reception.token, patientName ? { name: patientName } : {});
    const v = await createUnpaidVisit(reception.token, p.id, doctorId);
    return { id: v.body.visit.id as string, patient: p };
  };

  const v1 = await visit(docA.id);
  const v2 = await visit(docA.id, 'Ali, "Bhai"');
  const v3 = await visit(docB.id);
  expect((await api.pay(reception.token, v1.id, { method: 'cash' })).status).toBe(201);
  expect((await api.pay(reception.token, v2.id, { method: 'bank_transfer' })).status).toBe(201);
  expect((await api.pay(reception.token, v3.id, { method: 'card' })).status).toBe(201);

  const oldBill = async (doctorId: string, date: string, fee: number, receiptNumber: number) => {
    const v = await visit(doctorId);
    const at = new Date(`${date}T07:00:00Z`);
    await Bill.create({
      clinicId: new Types.ObjectId(admin.clinicId),
      visitId: new Types.ObjectId(v.id),
      date,
      receiptNumber,
      fee,
      discount: 0,
      amount: fee,
      method: 'cash',
      collectedBy: new Types.ObjectId(),
      createdAt: at,
    });
  };
  await oldBill(docA.id, yesterday, 1500, 101);
  await oldBill(docB.id, lastMonthDay, 2000, 102);

  return { admin, reception, docA, docB, visits: { v1, v2, v3 } };
}

describe('Billing summary', () => {
  it('5+6+7. today, month and average fee come from real payments', async () => {
    const s = await seed();
    const res = await api.get(s.admin.token, '/summary?range=today');
    expect(res.status).toBe(200);
    expect(res.body.cards.todayCollection).toBe(5000);
    expect(res.body.cards.paymentsToday).toBe(3);
    expect(res.body.cards.averageFee).toBe(1667); // (1500 + 1500 + 2000) / 3

    // This month: today's 5000, plus yesterday's 1500 only when yesterday is still in this month.
    const expectedMonth = 5000 + (yesterday >= monthStart ? 1500 : 0);
    expect(res.body.cards.monthCollection).toBe(expectedMonth);
  });

  it('8. doctor-wise collection and payment-method summary', async () => {
    const s = await seed();
    const res = await api.get(s.admin.token, '/summary?range=today');
    expect(res.body.byDoctor).toEqual([
      { doctorId: s.docA.id, doctorName: 'Dr Ahmed', patients: 2, collection: 3000 },
      { doctorId: s.docB.id, doctorName: 'Dr Khalid', patients: 1, collection: 2000 },
    ]);
    const methods = Object.fromEntries(res.body.byMethod.map((m: { method: string; collection: number }) => [m.method, m.collection]));
    expect(methods).toEqual({ cash: 1500, bank_transfer: 1500, card: 2000 });
  });

  it('9. every date filter changes the cards, doctor table, payment table and export', async () => {
    const s = await seed();
    const total = async (query: string) => (await api.get(s.admin.token, `/summary?${query}`)).body.selected;

    expect((await total('range=today')).payments).toBe(3);
    expect((await total(`range=yesterday`)).collection).toBe(1500);
    expect((await total('range=all')).payments).toBe(5);
    expect((await total('range=all')).collection).toBe(8500);
    expect((await total(`range=custom&from=${lastMonthDay}&to=${lastMonthDay}`)).collection).toBe(2000);
    expect((await total(`range=custom&from=${yesterday}&to=${today}`)).collection).toBe(6500);

    // the payment table follows the same filter
    const table = await api.get(s.admin.token, '/payments?range=all');
    expect(table.body.total).toBe(5);
    const yesterdayTable = await api.get(s.admin.token, '/payments?range=yesterday');
    expect(yesterdayTable.body.rows.map((r: { receiptNumber: number }) => r.receiptNumber)).toEqual([101]);

    // doctor-wise follows the filter
    const lastMonthDoctors = (await api.get(s.admin.token, `/summary?range=custom&from=${lastMonthDay}&to=${lastMonthDay}`)).body.byDoctor;
    expect(lastMonthDoctors).toEqual([{ doctorId: s.docB.id, doctorName: 'Dr Khalid', patients: 1, collection: 2000 }]);

    // export follows the filter: header + 1 row
    const csv = await api.get(s.admin.token, `/export.csv?range=yesterday`);
    expect(csv.text.slice(1).trim().split('\r\n')).toHaveLength(2);
  });

  it('refuses a broken custom range', async () => {
    const s = await seed();
    expect((await api.get(s.admin.token, '/summary?range=custom')).status).toBe(400);
    expect((await api.get(s.admin.token, '/summary?range=custom&from=2026-02-31&to=2026-03-01')).status).toBe(400);
    expect((await api.get(s.admin.token, `/summary?range=custom&from=${today}&to=${yesterday}`)).status).toBe(400);
    expect((await api.get(s.admin.token, '/summary?range=forever')).status).toBe(400);
  });

  it('only the admin can see financial reports and exports', async () => {
    const s = await seed();
    for (const path of ['/summary', '/payments', '/export.csv', '/report.pdf']) {
      expect((await api.get(s.reception.token, path)).status).toBe(403);
      expect((await api.get(s.docA.token, path)).status).toBe(403);
      expect((await request(app).get(`/api/billing${path}`)).status).toBe(401);
    }
  });
});

describe('Payment table', () => {
  it('lists the columns the page needs, newest first, with pages', async () => {
    const s = await seed();
    const res = await api.get(s.admin.token, '/payments?range=today');
    expect(res.body).toMatchObject({ total: 3, page: 1, totalPages: 1 });
    const row = res.body.rows.find((r: { receiptNumber: number }) => r.receiptNumber === 2);
    expect(row).toMatchObject({
      receipt: 'R-00002',
      patientName: 'Ali, "Bhai"',
      doctorName: 'Dr Ahmed',
      fee: 1500,
      amount: 1500,
      method: 'bank_transfer',
      methodLabel: 'Bank Transfer',
      status: 'Paid',
    });
    expect(typeof row.token).toBe('number');
    expect(typeof row.paidAt).toBe('string');
  });
});

describe('CSV export', () => {
  it('10. has headings, escapes special characters and uses a meaningful file name', async () => {
    const s = await seed();
    const res = await api.get(s.admin.token, '/export.csv?range=this_month');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="Clinic\d+_Billing_\d{4}-\d{2}\.csv"$/);

    expect(res.text.charCodeAt(0)).toBe(0xfeff);
    const lines = res.text.slice(1).trim().split('\r\n');
    expect(lines[0]).toBe(
      'Receipt Number,Patient Name,Patient Phone,Doctor Name,Token/Visit Number,Payment Date,Consultation Fee,Amount Paid,Payment Method,Payment Status'
    );
    const row = lines.find((l) => l.startsWith('R-00002'))!;
    expect(row).toContain('"Ali, ""Bhai"""');
    expect(row).toMatch(/,Dr Ahmed,\d+,\d{4}-\d{2}-\d{2} \d{2}:\d{2},1500,1500,Bank Transfer,Paid$/);
    // today's three payments are always in "this month"
    expect(lines.filter((l) => /^R-0000[123],/.test(l))).toHaveLength(3);
  });
});

describe('PDF report', () => {
  it('11. is a real PDF with the required sections', async () => {
    const s = await seed();
    const res = await request(app).get('/api/billing/report.pdf?range=all').set(bearer(s.admin.token)).buffer(true).parse(binary);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/pdf/);
    expect(res.headers['content-disposition']).toMatch(/filename="Clinic\d+_Billing_Report_All\.pdf"/);
    const text = (res.body as Buffer).toString('latin1');
    expect(text.startsWith('%PDF-')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    for (const needle of [
      'Billing and Collection Report',
      'Date range: All records',
      'Generated:',
      'Gross collections',
      'Net after expenses',
      'Doctor-wise collection',
      'Payment method breakdown',
      'Payment transactions',
      'Dr Ahmed',
      'Net collections after refunds: PKR 8,500',
    ]) {
      expect(text).toContain(needle);
    }
  });
});

describe('Clinic isolation', () => {
  it('12. another clinic sees none of these payments, receipts or exports', async () => {
    const a = await seed();
    const other = await registerClinic();

    const summary = await api.get(other.token, '/summary?range=all');
    expect(summary.body.selected).toMatchObject({ collection: 0, payments: 0 });
    expect(summary.body.byDoctor).toEqual([]);
    expect((await api.get(other.token, '/payments?range=all')).body.total).toBe(0);
    const csv = await api.get(other.token, '/export.csv?range=all');
    expect(csv.text.slice(1).trim().split('\r\n')).toHaveLength(1); // headings only
    expect((await api.get(other.token, '/receipts/1')).status).toBe(404);
    expect((await api.get(other.token, '/receipts/1/pdf')).status).toBe(404);

    // and the first clinic is unchanged
    expect((await api.get(a.admin.token, '/summary?range=all')).body.selected.payments).toBe(5);
  });

  it('ignores a clinicId sent by the browser', async () => {
    const a = await seed();
    const other = await registerClinic();
    const res = await request(app)
      .get(`/api/billing/summary?range=all&clinicId=${a.admin.clinicId}`)
      .set(bearer(other.token));
    expect(res.body.selected.payments).toBe(0);
  });
});

describe('Receipts', () => {
  it('13. show the exact payment details and do not change the payment', async () => {
    const s = await seed();
    // a fresh payment with a discount and a bank transfer
    const p = await newPatient(s.reception.token, { name: 'Sara Khan' });
    const v = await createUnpaidVisit(s.reception.token, p.id, s.docB.id);
    const paid = await api.pay(s.reception.token, v.body.visit.id, { method: 'bank_transfer', discount: 200 });
    expect(paid.status).toBe(201);

    const before = await Bill.findOne({ clinicId: s.admin.clinicId, receiptNumber: 4 });
    const res = await api.get(s.reception.token, '/receipts/4');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      receipt: 'R-00004',
      patientName: 'Sara Khan',
      doctorName: 'Dr Khalid',
      fee: 2000,
      discount: 200,
      amount: 1800,
      method: 'bank_transfer',
      methodLabel: 'Bank Transfer',
    });
    expect(res.body.clinic.name).toMatch(/^Clinic \d+$/);
    expect(res.body.patientPhone).toMatch(/^0300-\d{7}$/);
    expect(res.body.token).toBe(v.body.visit.tokenNumber);
    expect(res.body.paidAtText).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);

    // PDF download
    const pdf = await request(app).get('/api/billing/receipts/4/pdf').set(bearer(s.reception.token)).buffer(true).parse(binary);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toMatch(/application\/pdf/);
    const text = (pdf.body as Buffer).toString('latin1');
    expect(text.startsWith('%PDF-')).toBe(true);
    for (const needle of ['R-00004', 'Sara Khan', 'Dr Khalid', 'PKR 2,000', 'PKR 1,800', 'Bank Transfer']) expect(text).toContain(needle);

    // reading and downloading changed nothing
    const after = await Bill.findOne({ clinicId: s.admin.clinicId, receiptNumber: 4 });
    expect(after!.toObject()).toEqual(before!.toObject());

    expect((await api.get(s.reception.token, '/receipts/9999')).status).toBe(404);
    expect((await api.get(s.reception.token, '/receipts/abc')).status).toBe(404);
  });
});

describe('Payment records are protected', () => {
  it('cannot be edited or deleted through the app code', async () => {
    const s = await seed();
    const bill = (await Bill.findOne({ clinicId: s.admin.clinicId, receiptNumber: 1 }))!;
    bill.amount = 1;
    await expect(bill.save()).rejects.toThrow(/cannot be changed/);
    await expect(Bill.updateOne({ _id: bill._id }, { $set: { amount: 1 } })).rejects.toThrow(/cannot be changed/);
    await expect(Bill.findOneAndUpdate({ _id: bill._id }, { fee: 1 })).rejects.toThrow(/cannot be changed/);
    await expect(Bill.deleteOne({ _id: bill._id })).rejects.toThrow(/cannot be changed/);
    await expect(Bill.deleteMany({ clinicId: s.admin.clinicId })).rejects.toThrow(/cannot be changed/);
    expect((await Bill.findOne({ _id: bill._id }))!.amount).toBe(1500);
  });
});

describe('Payment methods', () => {
  it('accepts cash, bank transfer, card and other, and refuses unknown methods', async () => {
    const s = await seed();
    for (const method of ['cash', 'bank_transfer', 'card', 'other']) {
      const p = await newPatient(s.reception.token);
      const v = await createUnpaidVisit(s.reception.token, p.id, s.docA.id);
      const res = await api.pay(s.reception.token, v.body.visit.id, { method });
      expect(res.status).toBe(201);
    }
    const p = await newPatient(s.reception.token);
    const v = await createUnpaidVisit(s.reception.token, p.id, s.docA.id);
    expect((await api.pay(s.reception.token, v.body.visit.id, { method: 'crypto' })).status).toBe(400);
  });
});

describe('Full payment before the doctor sees the patient', () => {
  it('14. an unpaid patient is not in the doctor queue and cannot be called', async () => {
    const s = await seed();
    const p = await newPatient(s.reception.token);
    const v = await createUnpaidVisit(s.reception.token, p.id, s.docA.id);
    const visitId = v.body.visit.id as string;

    // not visible in the doctor's list
    const list = await request(app).get('/api/visits').set(bearer(s.docA.token));
    expect(list.body.visits.map((x: { id: string }) => x.id)).not.toContain(visitId);
    // but the receptionist still sees the token
    const recList = await request(app).get('/api/visits').set(bearer(s.reception.token));
    expect(recList.body.visits.map((x: { id: string }) => x.id)).toContain(visitId);

    // the doctor cannot call an unpaid patient directly
    const direct = await setStatus(s.docA.token, visitId, 'called');
    expect(direct.status).toBe(402);

    // once paid, the same patient is visible and can be called
    expect((await api.pay(s.reception.token, visitId)).status).toBe(201);
    const list2 = await request(app).get('/api/visits').set(bearer(s.docA.token));
    expect(list2.body.visits.map((x: { id: string }) => x.id)).toContain(visitId);
    expect((await setStatus(s.docA.token, visitId, 'called')).status).toBe(200);
  });

  it('call-next skips unpaid tokens and says so when only unpaid patients wait', async () => {
    const s = await seed();
    await Visit.updateMany({ clinicId: s.admin.clinicId, doctorId: s.docB.id }, { $set: { status: 'cancelled' } });
    const p = await newPatient(s.reception.token);
    await createUnpaidVisit(s.reception.token, p.id, s.docB.id);
    const res = await request(app).post('/api/doctor/call-next').set(bearer(s.docB.token));
    expect(res.status).toBe(404);
    expect(res.body.error).toMatch(/pay/i);
  });

  it('14b. paying twice is refused and a cancelled visit cannot be charged', async () => {
    const s = await seed();
    expect((await api.pay(s.reception.token, s.visits.v1.id)).status).toBe(409);
    const p = await newPatient(s.reception.token);
    const v = await createUnpaidVisit(s.reception.token, p.id, s.docA.id);
    await setStatus(s.reception.token, v.body.visit.id, 'cancelled');
    expect((await api.pay(s.reception.token, v.body.visit.id)).status).toBe(400);
  });
});