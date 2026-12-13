import { useEffect, useState } from 'react';
import { api, ApiError, downloadFile } from '../../api';
import { formatDateTime, rupees } from '../../format';
import { ErrorBanner, LoadingSkeleton, useToast } from '../../ui';
import '../../billing.css';
import { Receipt } from './billingTypes';

interface Props {
  receiptNumber: number;
  onClose: () => void;
}

/**
 * Shows one receipt. The data is READ from the server: opening, printing or downloading
 * a receipt never changes the payment.
 */
export default function ReceiptView({ receiptNumber, onClose }: Props) {
  const toast = useToast();
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api<Receipt>(`/billing/receipts/${receiptNumber}`)
      .then((r) => !cancelled && setReceipt(r))
      .catch((e) => !cancelled && setError(e instanceof ApiError ? e.message : 'Could not load the receipt'));
    return () => {
      cancelled = true;
    };
  }, [receiptNumber]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function downloadPdf() {
    if (!receipt) return;
    setDownloading(true);
    try {
      await downloadFile(`/billing/receipts/${receipt.receiptNumber}/pdf`, `Receipt_${receipt.receipt}.pdf`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not download the PDF');
    } finally {
      setDownloading(false);
    }
  }

  const rows: [string, string][] = receipt
    ? [
        ['Date and time', formatDateTime(receipt.paidAt)],
        ['Patient', receipt.patientName],
        ...(receipt.patientPhone ? ([['Patient phone', receipt.patientPhone]] as [string, string][]) : []),
        ['Doctor', receipt.doctorName],
        ['Token', `#${receipt.token}`],
      ]
    : [];

  return (
    <div className="receipt" role="dialog" aria-modal="true" aria-label="Payment receipt">
      {error && <ErrorBanner message={error} />}
      {!receipt && !error && <LoadingSkeleton lines={5} />}
      {receipt && (
        <>
          {receipt.clinic.logoUrl && <img className="document-logo" src={receipt.clinic.logoUrl} alt="Clinic logo" />}
          <h2>{receipt.clinic.name}</h2>
          <p className="receipt-sub">{[receipt.clinic.address, receipt.clinic.phone].filter(Boolean).join(' | ')}</p>
          <p className="receipt-title">Payment receipt</p>
          <p className="receipt-no">Receipt no <b>{receipt.receipt}</b></p>
          <dl>
            {rows.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <dl className="receipt-summary">
            <div><dt>Consultation fee</dt><dd>{rupees(receipt.fee)}</dd></div>
            {receipt.discount > 0 && <div><dt>Discount</dt><dd>- {rupees(receipt.discount)}</dd></div>}
            <div><dt>Payment method</dt><dd>{receipt.methodLabel}</dd></div>
            <div className="strong"><dt>Amount paid</dt><dd>{rupees(receipt.amount)}</dd></div>
          </dl>
          <div className="receipt-foot">
            <p>{receipt.clinic.receiptFooter || 'Thank you! Please keep this receipt.'}</p>
            <div className="stamp">
              <b>PAID</b>
            </div>
          </div>
        </>
      )}
      <div className="receipt-buttons">
        {receipt && <button type="button" onClick={() => window.print()}>Print receipt</button>}
        {receipt && (
          <button type="button" className="secondary" onClick={downloadPdf} disabled={downloading}>
            {downloading ? 'Preparing...' : 'Download PDF'}
          </button>
        )}
        <button type="button" className="secondary" onClick={onClose}>Close</button>
      </div>
    </div>
  );
}
