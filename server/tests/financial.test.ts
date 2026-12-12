import request from 'supertest';
import { app } from '../src/app';
import { Bill } from '../src/models/Bill';
import { Refund } from '../src/models/FinancialEntry';
import { bearer } from './helpers';
import { clinicWithStaff, createUnpaidVisit, newPatient } from './phase2helpers';

async function paidSetup() {
  const staff=await clinicWithStaff();
  await request(app).patch('/api/clinic/settings').set(bearer(staff.admin.token)).send({doctorFee:1000});
  const patient=await newPatient(staff.reception.token);
  const visit=await createUnpaidVisit(staff.reception.token,patient.id,staff.doctor.id);
  await request(app).post('/api/billing').set(bearer(staff.reception.token)).send({visitId:visit.body.visit.id,method:'cash'}).expect(201);
  const bill=await Bill.findOne({visitId:visit.body.visit.id});
  if(!bill) throw new Error('Payment setup failed');
  return {...staff,bill};
}

describe('Phase 1E financial records',()=>{
  it('records a linked partial refund without changing the original payment',async()=>{
    const s=await paidSetup();
    await request(app).post('/api/billing/refunds').set(bearer(s.admin.token)).send({paymentId:String(s.bill._id),amount:250,method:'cash',reason:'Patient overpaid'}).expect(201);
    const original=await Bill.findById(s.bill._id);
    expect(original?.amount).toBe(1000);
    const refund=await Refund.findOne({paymentId:s.bill._id});
    expect(refund).toMatchObject({amount:250,kind:'refund',reason:'Patient overpaid'});
  });
  it('rejects over-refunds and restricts refunds to admins',async()=>{
    const s=await paidSetup();
    await request(app).post('/api/billing/refunds').set(bearer(s.reception.token)).send({paymentId:String(s.bill._id),amount:100,method:'cash',reason:'Approved refund'}).expect(403);
    await request(app).post('/api/billing/refunds').set(bearer(s.admin.token)).send({paymentId:String(s.bill._id),amount:1001,method:'cash',reason:'Approved refund'}).expect(400);
  });
  it('records expenses and computes daily cash close with variance',async()=>{
    const s=await paidSetup();
    await request(app).post('/api/billing/expenses').set(bearer(s.admin.token)).send({amount:100,category:'Supplies',description:'Clinic stationery',method:'cash'}).expect(201);
    const date=s.bill.date;
    const response=await request(app).post('/api/billing/cash-close').set(bearer(s.admin.token)).send({date,openingCash:200,countedClosing:900}).expect(201);
    expect(response.body).toMatchObject({cashCollections:1000,cashRefunds:0,cashExpenses:100,expectedClosing:1100,countedClosing:900,variance:-200});
  });
});
