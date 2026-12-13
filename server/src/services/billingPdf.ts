import { DayRange } from '../utils/billingRange';
import { clinicDateTime } from '../utils/money';
import { fitText, PdfDocument, Rgb } from '../utils/pdf';
import { METHOD_LABEL, PaymentRecord, ReceiptData, Summary } from './billingReport.service';

const INK: Rgb = [0.09, 0.1, 0.15];
const GREY: Rgb = [0.4, 0.44, 0.5];
const BRAND: Rgb = [0.22, 0.19, 0.64];
const HEAD_BG: Rgb = [0.93, 0.94, 0.98];

interface Col {
  header: string;
  width: number;
  align?: 'left' | 'right';
}

interface ReportInput {
  clinic: { name: string; phone: string; address: string; currency?: string };
  range: DayRange;
  summary: Summary;
  records: PaymentRecord[];
  generatedAt?: Date;
}

/** The printable financial report (A4, landscape). */
export function buildReportPdf(input: ReportInput): Buffer {
  const { clinic, range, summary, records } = input;
  const money = (n: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: clinic.currency ?? 'PKR', maximumFractionDigits: 0 }).format(Math.round(n));
  const generated = clinicDateTime(input.generatedAt ?? new Date());
  const doc = new PdfDocument(842, 595);
  const M = 36; // page margin
  const RIGHT = doc.width - M;
  const BOTTOM = doc.height - 40;
  let page = doc.addPage();
  let y = M;

  const newPage = () => {
    page = doc.addPage();
    y = M;
  };
  const need = (h: number) => {
    if (y + h > BOTTOM) newPage();
  };

  // ----- heading -----
  doc.text(page, M, y + 16, clinic.name || 'Clinic', { size: 20, bold: true, color: BRAND });
  y += 30;
  const contact = [clinic.address, clinic.phone].filter(Boolean).join('  |  ');
  if (contact) {
    doc.text(page, M, y, contact, { size: 9, color: GREY });
    y += 14;
  }
  doc.line(page, M, y, RIGHT, y, 1.2, BRAND);
  y += 22;
  doc.text(page, M, y, 'Billing and Collection Report', { size: 14, bold: true, color: INK });
  y += 16;
  doc.text(page, M, y, `Date range: ${range.label}`, { size: 10, color: INK });
  doc.text(page, RIGHT, y, `Generated: ${generated}`, { size: 10, color: GREY, align: 'right' });
  y += 24;

  // ----- headline numbers -----
  const boxes: [string, string][] = [
    ['Gross collections', money(summary.grossCollections ?? summary.collection)],
    ['Refunds', money(summary.totalRefunds ?? 0)],
    ['Net collections', money(summary.netCollections ?? summary.collection)],
    ['Expenses', money(summary.totalExpenses ?? 0)],
    ['Net after expenses', money(summary.netAfterExpenses ?? summary.collection)],
  ];
  const boxW = (RIGHT - M - 4 * 8) / 5;
  boxes.forEach(([label, value], i) => {
    const x = M + i * (boxW + 8);
    doc.rect(page, x, y, boxW, 46, HEAD_BG);
    doc.text(page, x + 10, y + 16, label, { size: 9, color: GREY });
    doc.text(page, x + 8, y + 36, value, { size: 12, bold: true, color: INK });
  });
  y += 46 + 22;

  // ----- a simple table helper -----
  const drawHeader = (cols: Col[], x0: number) => {
    const total = cols.reduce((s, c) => s + c.width, 0);
    doc.rect(page, x0, y - 11, total, 17, HEAD_BG);
    let x = x0;
    for (const c of cols) {
      const tx = c.align === 'right' ? x + c.width - 5 : x + 5;
      doc.text(page, tx, y, c.header, { size: 8.5, bold: true, color: INK, align: c.align === 'right' ? 'right' : 'left' });
      x += c.width;
    }
    y += 16;
  };
  const drawRow = (cols: Col[], cells: string[], x0: number, bold = false) => {
    let x = x0;
    cols.forEach((c, i) => {
      const text = fitText(cells[i] ?? '', c.width - 10, 8.5, bold);
      const tx = c.align === 'right' ? x + c.width - 5 : x + 5;
      doc.text(page, tx, y, text, { size: 8.5, bold, color: INK, align: c.align === 'right' ? 'right' : 'left' });
      x += c.width;
    });
    const total = cols.reduce((s, c) => s + c.width, 0);
    doc.line(page, x0, y + 5, x0 + total, y + 5, 0.3, [0.85, 0.86, 0.9]);
    y += 15;
  };
  const section = (title: string) => {
    need(60);
    doc.text(page, M, y, title, { size: 11.5, bold: true, color: BRAND });
    y += 16;
  };

  // ----- doctor-wise collection -----
  section('Doctor-wise collection');
  const docCols: Col[] = [
    { header: 'Doctor', width: 260 },
    { header: 'Patients', width: 80, align: 'right' },
    { header: 'Collection', width: 120, align: 'right' },
  ];
  drawHeader(docCols, M);
  if (summary.byDoctor.length === 0) {
    drawRow(docCols, ['No payments in this range', '', ''], M);
  }
  for (const d of summary.byDoctor) {
    need(20);
    drawRow(docCols, [d.doctorName, String(d.patients), money(d.collection)], M);
  }
  y += 14;

  // ----- payment methods -----
  section('Payment method breakdown');
  const methodCols: Col[] = [
    { header: 'Method', width: 260 },
    { header: 'Payments', width: 80, align: 'right' },
    { header: 'Collection', width: 120, align: 'right' },
  ];
  drawHeader(methodCols, M);
  if (summary.byMethod.length === 0) drawRow(methodCols, ['No payments in this range', '', ''], M);
  for (const m of summary.byMethod) {
    need(20);
    drawRow(methodCols, [m.label, String(m.payments), money(m.collection)], M);
  }
  y += 14;

  // ----- transactions -----
  const txCols: Col[] = [
    { header: 'Receipt', width: 58 },
    { header: 'Date and time', width: 100 },
    { header: 'Patient', width: 150 },
    { header: 'Doctor', width: 150 },
    { header: 'Token', width: 40, align: 'right' },
    { header: 'Fee', width: 62, align: 'right' },
    { header: 'Paid', width: 62, align: 'right' },
    { header: 'Method', width: 90 },
    { header: 'Status', width: 50 },
  ];
  section('Payment transactions');
  need(40);
  drawHeader(txCols, M);
  if (records.length === 0) drawRow(txCols, ['No payments in this range'], M);
  for (const r of records) {
    if (y + 20 > BOTTOM) {
      newPage();
      drawHeader(txCols, M);
    }
    drawRow(
      txCols,
      [r.receipt, clinicDateTime(r.paidAt), r.patientName, r.doctorName, String(r.token), money(r.fee), money(r.amount), METHOD_LABEL[r.method], r.status],
      M
    );
  }

  // ----- final total -----
  need(40);
  y += 6;
  doc.line(page, M, y, RIGHT, y, 1.2, INK);
  y += 18;
  doc.text(page, RIGHT, y, `Net collections after refunds: ${money(summary.netCollections ?? summary.collection)} (gross ${money(summary.grossCollections ?? summary.collection)})`, {
    size: 12,
    bold: true,
    color: INK,
    align: 'right',
  });

  // ----- footer on every page -----
  doc.pages.forEach((_, i) => {
    doc.line(i, M, doc.height - 30, RIGHT, doc.height - 30, 0.4);
    doc.text(i, M, doc.height - 18, `${clinic.name || 'Clinic'} - Billing report - ${range.label}`, { size: 8, color: GREY });
    doc.text(i, RIGHT, doc.height - 18, `Page ${i + 1} of ${doc.pages.length}`, { size: 8, color: GREY, align: 'right' });
  });

  return doc.toBuffer();
}

/** One payment receipt (A5, portrait). */
export function buildReceiptPdf(r: ReceiptData): Buffer {
  const doc = new PdfDocument(420, 595);
  const page = doc.addPage();
  const M = 36;
  const RIGHT = doc.width - M;
  const MID = doc.width / 2;
  let y = 56;
  const receiptMoney = (n: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: r.clinic.currency ?? 'PKR', maximumFractionDigits: 0 }).format(Math.round(n));

  doc.text(page, MID, y, (r.clinic.name || 'Clinic').toUpperCase(), { size: 22, bold: true, color: BRAND, align: 'center' });
  y += 18;
  const contact = [r.clinic.address, r.clinic.phone].filter(Boolean).join('  |  ');
  if (contact) {
    doc.text(page, MID, y, fitText(contact, doc.width - 2 * M, 9), { size: 9, color: GREY, align: 'center' });
    y += 16;
  }
  y += 6;
  doc.text(page, MID, y, 'PAYMENT RECEIPT', { size: 11, bold: true, color: GREY, align: 'center' });
  y += 10;
  doc.line(page, M, y, RIGHT, y, 1.5, BRAND);
  y += 22;
  doc.text(page, MID, y, `Receipt number ${r.receipt}`, { size: 13, bold: true, color: INK, align: 'center' });
  y += 28;

  const lines: [string, string, boolean?][] = [
    ['Date and time', r.paidAtText],
    ['Patient', r.patientName],
    ...(r.patientPhone ? ([['Patient phone', r.patientPhone]] as [string, string][]) : []),
    ['Doctor', r.doctorName],
    ['Token number', `#${r.token}`],
    ['Consultation fee', receiptMoney(r.fee)],
    ...(r.discount > 0 ? ([['Discount', `- ${receiptMoney(r.discount)}`]] as [string, string][]) : []),
    ['Payment method', r.methodLabel],
    ['Amount paid', receiptMoney(r.amount), true],
  ];
  for (const [label, value, strong] of lines) {
    if (label === 'Consultation fee') {
      doc.text(page, M, y + 4, 'PAYMENT SUMMARY', { size: 10, bold: true, color: BRAND });
      doc.line(page, M, y + 11, RIGHT, y + 11, 1, BRAND);
      y += 30;
    }
    doc.text(page, M, y, label, { size: 10.5, color: GREY });
    doc.text(page, RIGHT, y, fitText(value, 220, strong ? 14 : 10.5, !!strong), {
      size: strong ? 14 : 10.5,
      bold: !!strong,
      color: INK,
      align: 'right',
    });
    doc.line(page, M, y + 9, RIGHT, y + 9, 0.3, [0.8, 0.82, 0.88]);
    y += 28;
  }

  y += 16;
  doc.text(page, M, y, r.clinic.receiptFooter || 'Thank you. Please keep this receipt.', { size: 9.5, color: GREY });
  doc.text(page, RIGHT, y + 4, 'PAID', { size: 22, bold: true, color: [0.72, 0.11, 0.11], align: 'right' });

  return doc.toBuffer();
}
