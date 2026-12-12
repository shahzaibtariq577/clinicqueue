import { Types } from 'mongoose';
import { Bill } from '../models/Bill';
import { Refund, Expense, CashClose, RefundBalance } from '../models/FinancialEntry';
import { AppError } from '../utils/AppError';
import { todayString } from '../utils/date';

const id = (v:string) => new Types.ObjectId(v);
export async function assertCashOpen(clinicId:string,date:string,method:string) { if(method==='cash' && await CashClose.exists({clinicId:id(clinicId),date})) throw new AppError(409,'Cash is already closed for this date; cash transactions are locked'); }
export async function refundPayment(clinicId:string,userId:string,paymentId:string,amount:number,method:string,reason:string,kind:'refund'|'reversal'='refund') {
  await assertCashOpen(clinicId,todayString(),method);
  const bill = await Bill.findOne({_id:paymentId,clinicId}).lean();
  if(!bill) throw new AppError(404,'Original payment not found');
  let balance=await RefundBalance.findOne({clinicId:id(clinicId),paymentId:id(paymentId)}).lean();
  const already=balance?.refundedTotal??0;
  const remaining=bill.amount-already;
  if(remaining<=0) throw new AppError(409,'This payment has already been fully refunded or reversed');
  if(amount>remaining) throw new AppError(400,`Amount exceeds the refundable balance of ${remaining}`);
  if(kind==='reversal' && (already>0 || amount!==remaining)) throw new AppError(400,'A reversal must reverse the entire remaining payment balance');
  // Atomic conditional increment prevents two simultaneous requests from refunding beyond the payment amount.
  try {
    await RefundBalance.findOneAndUpdate(
      {clinicId:id(clinicId),paymentId:id(paymentId),refundedTotal:{$lte:bill.amount-amount}},
      {$inc:{refundedTotal:amount}},
      {upsert:true,new:true,setDefaultsOnInsert:true}
    );
  } catch(err) {
    if((err as {code?:number}).code===11000 || (err as {name?:string}).name==='MongoServerError') throw new AppError(409,'Refund balance changed. Reload the payment and try again');
    throw err;
  }
  let entry: Awaited<ReturnType<typeof Refund.create>>;
  try { entry=await Refund.create({clinicId:id(clinicId),paymentId:id(paymentId),amount,method,reason,kind,createdBy:id(userId),date:todayString()}); }
  catch(err) { await RefundBalance.updateOne({clinicId:id(clinicId),paymentId:id(paymentId)},{$inc:{refundedTotal:-amount}}); throw err; }
  return {id:String(entry._id),paymentId:String(bill._id),receiptNumber:bill.receiptNumber,amount,remaining:remaining-amount,kind};
}
export async function addExpense(clinicId:string,userId:string,input:{amount:number;category:string;description:string;method: IExpenseMethod}) {
  await assertCashOpen(clinicId,todayString(),input.method);
  return Expense.create({...input,clinicId:id(clinicId),createdBy:id(userId),date:todayString()});
}
type IExpenseMethod='cash'|'bank_transfer'|'easypaisa'|'jazzcash'|'card'|'other';
export async function cashPosition(clinicId:string,date:string,openingCash=0) {
  const clinic=id(clinicId);
  const [collections,refunds,expenses,closed] = await Promise.all([
    Bill.aggregate([{ $match:{clinicId:clinic,date,method:'cash'} },{$group:{_id:null,total:{$sum:'$amount'}}}]),
    Refund.aggregate([{ $match:{clinicId:clinic,date,method:'cash'} },{$group:{_id:null,total:{$sum:'$amount'}}}]),
    Expense.aggregate([{ $match:{clinicId:clinic,date,method:'cash'} },{$group:{_id:null,total:{$sum:'$amount'}}}]),
    CashClose.findOne({clinicId:clinic,date}).lean(),
  ]);
  const cashCollections=collections[0]?.total??0, cashRefunds=refunds[0]?.total??0, cashExpenses=expenses[0]?.total??0;
  return {date,openingCash,cashCollections,cashRefunds,cashExpenses,expectedClosing:openingCash+cashCollections-cashRefunds-cashExpenses,closing:closed};
}
export async function closeCash(clinicId:string,userId:string,input:{date:string;openingCash:number;countedClosing:number;notes?:string}) {
  const position=await cashPosition(clinicId,input.date,input.openingCash);
  if(position.closing) throw new AppError(409,'Cash has already been closed for this date');
  try { return await CashClose.create({clinicId:id(clinicId),date:input.date,openingCash:input.openingCash,cashCollections:position.cashCollections,cashRefunds:position.cashRefunds,cashExpenses:position.cashExpenses,expectedClosing:position.expectedClosing,countedClosing:input.countedClosing,variance:input.countedClosing-position.expectedClosing,notes:input.notes??'',createdBy:id(userId)}); } catch(err) { if((err as {code?:number}).code===11000) throw new AppError(409,'Cash has already been closed for this date'); throw err; }
}
export async function financialTotals(clinicId:string,from?:string|null,to?:string|null) {
  const clinic=id(clinicId);
  const dateRange=(from||to)?{...(from?{$gte:from}:{}),...(to?{$lte:to}:{})}:undefined;
  const [gross,refunds,expenses] = await Promise.all([
    Bill.aggregate([{$match:{clinicId:clinic,...(dateRange?{date:dateRange}:{})}},{$group:{_id:null,total:{$sum:'$amount'}}}]),
    Refund.aggregate([{$match:{clinicId:clinic,...(dateRange?{date:dateRange}:{})}},{$group:{_id:null,total:{$sum:'$amount'}}}]),
    Expense.aggregate([{$match:{clinicId:clinic,...(dateRange?{date:dateRange}:{})}},{$group:{_id:null,total:{$sum:'$amount'}}}]),
  ]);
  const grossCollections=gross[0]?.total??0, totalRefunds=refunds[0]?.total??0, totalExpenses=expenses[0]?.total??0;
  return {grossCollections,totalRefunds,netCollections:grossCollections-totalRefunds,totalExpenses,netAfterExpenses:grossCollections-totalRefunds-totalExpenses};
}

export async function financialLedger(clinicId:string,from:string,to:string) {
  const clinic=id(clinicId);
  const [refunds,expenses,closings]=await Promise.all([
    Refund.find({clinicId:clinic,date:{$gte:from,$lte:to}}).populate('paymentId','receiptNumber').sort({createdAt:-1}).lean(),
    Expense.find({clinicId:clinic,date:{$gte:from,$lte:to}}).sort({createdAt:-1}).lean(),
    CashClose.find({clinicId:clinic,date:{$gte:from,$lte:to}}).sort({date:-1}).lean(),
  ]);
  return {
    refunds:refunds.map(r=>({id:String(r._id),paymentId:String(r.paymentId && (r.paymentId as any)._id ? (r.paymentId as any)._id : r.paymentId),receiptNumber:(r.paymentId as any)?.receiptNumber??null,amount:r.amount,method:r.method,reason:r.reason,kind:r.kind,date:r.date,createdAt:r.createdAt})),
    expenses:expenses.map(e=>({id:String(e._id),date:e.date,amount:e.amount,category:e.category,description:e.description,method:e.method,createdAt:e.createdAt})),
    cashClosings:closings.map(c=>({id:String(c._id),date:c.date,openingCash:c.openingCash,cashCollections:c.cashCollections,cashRefunds:c.cashRefunds,cashExpenses:c.cashExpenses,expectedClosing:c.expectedClosing,countedClosing:c.countedClosing,variance:c.variance,notes:c.notes,createdAt:c.createdAt})),
  };
}
