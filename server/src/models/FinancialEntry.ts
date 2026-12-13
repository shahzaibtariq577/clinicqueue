import { Schema, Types, model } from 'mongoose';

const immutable = (schema: any, message: string) => {
  schema.pre('save', function (this: any, next: (err?: Error) => void) { if (!this.isNew) return next(new Error(message)); next(); });
  schema.pre('deleteOne', { document: true, query: false }, function (next: (err?: Error) => void) { next(new Error(message)); });
  for (const op of ['updateOne','updateMany','findOneAndUpdate','replaceOne','findOneAndReplace','deleteOne','deleteMany','findOneAndDelete'] as const) schema.pre(op, function (next: (err?: Error) => void) { next(new Error(message)); });
};

export interface IRefund { clinicId: Types.ObjectId; paymentId: Types.ObjectId; amount: number; method: string; reason: string; kind: 'refund'|'reversal'; createdBy: Types.ObjectId; date: string; createdAt?:Date; }
const refundSchema = new Schema<IRefund>({ clinicId:{type:Schema.Types.ObjectId,required:true}, paymentId:{type:Schema.Types.ObjectId,ref:'Bill',required:true}, amount:{type:Number,required:true,min:1}, method:{type:String,enum:['cash','bank_transfer','easypaisa','jazzcash','card','other','online'],required:true}, reason:{type:String,required:true,trim:true,maxlength:500}, kind:{type:String,enum:['refund','reversal'],required:true}, createdBy:{type:Schema.Types.ObjectId,ref:'User',required:true}, date:{type:String,required:true} },{timestamps:true});
refundSchema.index({clinicId:1,paymentId:1,createdAt:1}); immutable(refundSchema,'Refund records cannot be changed or deleted');
export const Refund = model<IRefund>('Refund',refundSchema);

export interface IExpense { clinicId:Types.ObjectId; date:string; amount:number; category:string; description:string; method:'cash'|'bank_transfer'|'easypaisa'|'jazzcash'|'card'|'other'; createdBy:Types.ObjectId; createdAt?:Date; }
const expenseSchema = new Schema<IExpense>({clinicId:{type:Schema.Types.ObjectId,required:true},date:{type:String,required:true},amount:{type:Number,required:true,min:1},category:{type:String,required:true,trim:true,maxlength:80},description:{type:String,required:true,trim:true,maxlength:500},method:{type:String,enum:['cash','bank_transfer','easypaisa','jazzcash','card','other'],required:true},createdBy:{type:Schema.Types.ObjectId,ref:'User',required:true}},{timestamps:true});
expenseSchema.index({clinicId:1,date:1}); immutable(expenseSchema,'Expense records cannot be changed or deleted');
export const Expense = model<IExpense>('Expense',expenseSchema);

export interface ICashClose { clinicId:Types.ObjectId; date:string; openingCash:number; cashCollections:number; cashRefunds:number; cashExpenses:number; expectedClosing:number; countedClosing:number; variance:number; notes:string; createdBy:Types.ObjectId; createdAt?:Date; }
const closeSchema = new Schema<ICashClose>({clinicId:{type:Schema.Types.ObjectId,required:true},date:{type:String,required:true},openingCash:{type:Number,required:true,min:0},cashCollections:{type:Number,required:true,min:0},cashRefunds:{type:Number,required:true,min:0},cashExpenses:{type:Number,required:true,min:0},expectedClosing:{type:Number,required:true},countedClosing:{type:Number,required:true,min:0},variance:{type:Number,required:true},notes:{type:String,default:'',maxlength:500},createdBy:{type:Schema.Types.ObjectId,ref:'User',required:true}},{timestamps:true});
closeSchema.index({clinicId:1,date:1},{unique:true}); immutable(closeSchema,'Cash closing records cannot be changed or deleted');
export const CashClose = model<ICashClose>('CashClose',closeSchema);

/** Internal atomic balance guard. The immutable Refund ledger remains the source of truth. */
interface IRefundBalance { clinicId:Types.ObjectId; paymentId:Types.ObjectId; refundedTotal:number; }
const refundBalanceSchema=new Schema<IRefundBalance>({clinicId:{type:Schema.Types.ObjectId,required:true},paymentId:{type:Schema.Types.ObjectId,required:true},refundedTotal:{type:Number,required:true,default:0}},{timestamps:true});
refundBalanceSchema.index({clinicId:1,paymentId:1},{unique:true});
export const RefundBalance=model<IRefundBalance>('RefundBalance',refundBalanceSchema);
