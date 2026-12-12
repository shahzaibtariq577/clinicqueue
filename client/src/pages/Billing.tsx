import { useCallback, useState } from 'react';
import { useAuth } from '../AuthContext';
import CollectFees from '../components/billing/CollectFees';
import FinancialOverview from '../components/billing/FinancialOverview';
import ReceiptView from '../components/billing/ReceiptView';
import FinancialControls from '../components/billing/FinancialControls';
import { PageHeader } from '../ui';
import '../billing.css';

/**
 * Billing. Everyone here (admin and receptionist) collects fees and opens receipts.
 * Only the admin also sees the money dashboard, doctor-wise report, exports and payment history.
 */
export default function Billing() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [receipt, setReceipt] = useState<number | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const closeReceipt = useCallback(() => setReceipt(null), []);

  return (
    <div className="page">
      <PageHeader
        title="Billing"
        subtitle={isAdmin ? 'Collect fees, and follow the clinic income by day, doctor and payment method.' : 'Collect the consultation fee before the patient sees the doctor.'}
      />

      {isAdmin && <><FinancialOverview onReceipt={setReceipt} refreshKey={refreshKey} /><FinancialControls refreshKey={refreshKey} onChanged={() => setRefreshKey((k) => k + 1)} /></>}

      <div className={isAdmin ? 'mt' : undefined}>
        <CollectFees onReceipt={setReceipt} onCollected={() => setRefreshKey((k) => k + 1)} />
      </div>

      {receipt !== null && <ReceiptView receiptNumber={receipt} onClose={closeReceipt} />}
    </div>
  );
}
