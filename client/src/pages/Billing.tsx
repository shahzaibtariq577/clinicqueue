import { useCallback, useState } from 'react';
import { useAuth } from '../AuthContext';
import CollectFees from '../components/billing/CollectFees';
import FinancialOverview from '../components/billing/FinancialOverview';
import ReceiptView from '../components/billing/ReceiptView';
import FinancialControls from '../components/billing/FinancialControls';
import { PageHeader } from '../ui';
import '../billing.css';

type BillingTab = 'overview' | 'collect' | 'transactions' | 'controls';
const TABS: { id: BillingTab; label: string; description: string }[] = [
  { id: 'overview', label: 'Overview', description: 'Collection performance and financial summaries.' },
  { id: 'collect', label: 'Collect payment', description: 'Record a consultation payment and issue its receipt.' },
  { id: 'transactions', label: 'Transactions & receipts', description: 'Find recorded payments and open receipts.' },
  { id: 'controls', label: 'Financial controls', description: 'Refunds, reversals, expenses and cash closing.' },
];

/** Billing workspace. Existing billing components and API behavior are intentionally reused. */
export default function Billing() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [receipt, setReceipt] = useState<number | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [tab, setTab] = useState<BillingTab>(isAdmin ? 'overview' : 'collect');
  const closeReceipt = useCallback(() => setReceipt(null), []);

  return (
    <div className="page">
      <PageHeader title="Billing" subtitle={isAdmin ? 'A clear workspace for collecting fees and managing clinic finances.' : 'Collect the consultation fee and provide the patient with a receipt.'} />
      {isAdmin && (
        <div className="workspace-tabs no-print" role="tablist" aria-label="Billing sections">
          {TABS.map((item) => (
            <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} className={`workspace-tab ${tab === item.id ? 'active' : ''}`} onClick={() => setTab(item.id)}>
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      )}
      {isAdmin && <p className="workspace-description">{TABS.find((item) => item.id === tab)?.description}</p>}
      {(!isAdmin || tab === 'collect') && <CollectFees onReceipt={setReceipt} onCollected={() => setRefreshKey((k) => k + 1)} />}
      {isAdmin && tab === 'overview' && <FinancialOverview onReceipt={setReceipt} refreshKey={refreshKey} mode="overview" />}
      {isAdmin && tab === 'transactions' && <FinancialOverview onReceipt={setReceipt} refreshKey={refreshKey} mode="transactions" />}
      {isAdmin && tab === 'controls' && <FinancialControls refreshKey={refreshKey} onChanged={() => setRefreshKey((k) => k + 1)} />}
      {receipt !== null && <ReceiptView receiptNumber={receipt} onClose={closeReceipt} />}
    </div>
  );
}
