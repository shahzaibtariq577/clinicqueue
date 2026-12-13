// Shapes of the data the billing endpoints send (see server/src/routes/billing.routes.ts).

export type PayMethod = 'cash' | 'bank_transfer' | 'easypaisa' | 'jazzcash' | 'card' | 'other' | 'online';

/** Methods the receptionist can choose. ('online' only exists on old payments.) */
export const METHOD_CHOICES: { value: PayMethod; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'bank_transfer', label: 'Bank Transfer' },
  { value: 'easypaisa', label: 'Easypaisa' },
  { value: 'jazzcash', label: 'JazzCash' },
  { value: 'card', label: 'Card' },
  { value: 'other', label: 'Other' },
];

export const METHOD_LABEL: Record<PayMethod, string> = {
  cash: 'Cash',
  bank_transfer: 'Bank Transfer',
  easypaisa: 'Easypaisa',
  jazzcash: 'JazzCash',
  card: 'Card',
  other: 'Other',
  online: 'Online wallet (old)',
};

export type RangePreset = 'today' | 'yesterday' | 'this_week' | 'this_month' | 'custom' | 'all';

export const RANGE_CHOICES: { value: RangePreset; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'this_week', label: 'This week' },
  { value: 'this_month', label: 'This month' },
  { value: 'custom', label: 'Custom range' },
  { value: 'all', label: 'All records' },
];

export interface Summary {
  range: { preset: RangePreset; from: string | null; to: string | null; label: string; fileLabel: string };
  cards: { todayCollection: number; monthCollection: number; paymentsToday: number; averageFee: number };
  selected: { collection: number; payments: number; averageFee: number; grossCollections:number; totalRefunds:number; netCollections:number; totalExpenses:number; netAfterExpenses:number };
  daily: { date: string; collection: number }[];
  byDoctor: { doctorId: string; doctorName: string; patients: number; collection: number }[];
  byMethod: { method: PayMethod; label: string; payments: number; collection: number }[];
}

export interface PaymentRow {
  paymentId: string;
  receiptNumber: number;
  receipt: string;
  visitId: string;
  patientName: string;
  doctorName: string;
  token: number;
  paidAt: string;
  fee: number;
  discount: number;
  amount: number;
  method: PayMethod;
  methodLabel: string;
  status: 'Paid';
}

export interface PaymentsPage {
  rows: PaymentRow[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface Receipt {
  receiptNumber: number;
  receipt: string;
  clinic: { name: string; phone: string; address: string; logoUrl?: string; receiptFooter?: string; currency?: 'PKR' | 'USD' | 'EUR' | 'GBP' };
  patientName: string;
  patientPhone: string;
  doctorName: string;
  token: number;
  fee: number;
  discount: number;
  amount: number;
  methodLabel: string;
  paidAt: string;
}
