import { FormEvent, ReactNode, useCallback, useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../api';
import { useAuth } from '../AuthContext';
import { ageText, formatBirthDate, formatDate, formatPhone, rupees } from '../format';
import PatientAppointments from '../components/PatientAppointments';
import { Errors, emptyForm, formFromPatient, PatientFields, toBody, validate } from '../components/PatientForm';
import { PatientProfile as ProfileData } from '../types';
import { PaymentsTab, PrescriptionsTab, VisitsTab } from '../components/PatientProfileTabs';
import ReceiptView from '../components/billing/ReceiptView';
import { Drawer, ErrorBanner, LoadingSkeleton, PageHeader, StatCard, useToast } from '../ui';
import '../patientProfile.css';

type TabKey = 'visits' | 'prescriptions' | 'appointments' | 'payments';

const todayDay = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const formatTime = (t: string) => {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

/** One "label: value" row inside a details card. */
function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="pp-detail">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/**
 * The full profile of one patient (admin and receptionist).
 * The top (details and totals) comes from /patients/:id/profile. Each tab loads its own list when it is opened.
 * Prescriptions and the doctor's notes are shown to the admin only, exactly like the rest of the app.
 */
export default function PatientProfile() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const isAdmin = user?.role === 'admin';
  const [params, setParams] = useSearchParams();

  const [data, setData] = useState<ProfileData | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [receipt, setReceipt] = useState<number | null>(null);

  // Edit drawer
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  const tabs: { key: TabKey; label: string }[] = [
    { key: 'visits', label: 'Visits' },
    ...(isAdmin ? [{ key: 'prescriptions' as const, label: 'Prescriptions' }] : []),
    { key: 'appointments', label: 'Appointments' },
    { key: 'payments', label: 'Payments' },
  ];
  const asked = params.get('tab') as TabKey | null;
  const tab: TabKey = tabs.some((t) => t.key === asked) ? (asked as TabKey) : 'visits';
  const chooseTab = (key: TabKey) => {
    params.set('tab', key);
    setParams(params, { replace: true });
  };

  useEffect(() => {
    let ignore = false;
    setError('');
    api<ProfileData>(`/patients/${id}/profile`)
      .then((d) => !ignore && setData(d))
      .catch((err) => !ignore && setError(err instanceof Error ? err.message : 'Could not load the patient'));
    return () => {
      ignore = true;
    };
  }, [id, reload]);

  const closeReceipt = useCallback(() => setReceipt(null), []);

  const openEdit = () => {
    if (!data) return;
    setForm(formFromPatient(data.patient));
    setErrors({});
    setFormError('');
    setEditing(true);
  };
  const closeEdit = useCallback(() => !busy && setEditing(false), [busy]);

  const onSave = async (e: FormEvent) => {
    e.preventDefault();
    const found = validate(form);
    setErrors(found);
    setFormError('');
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    try {
      await api(`/patients/${id}`, { method: 'PATCH', body: toBody(form, 'edit') });
      toast.success(`${form.name.trim()} was updated.`);
      setEditing(false);
      setReload((n) => n + 1);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save the changes';
      if (err instanceof ApiError && err.status === 409) setErrors({ phone: msg });
      else setFormError(msg);
    } finally {
      setBusy(false);
    }
  };

  if (error) {
    return (
      <div className="page">
        <PageHeader title="Patient" back={{ to: '/patients', label: 'Patients' }} />
        <ErrorBanner message={error} onRetry={() => setReload((n) => n + 1)} />
      </div>
    );
  }
  if (!data) {
    return (
      <div className="page">
        <PageHeader title="Patient" back={{ to: '/patients', label: 'Patients' }} />
        <LoadingSkeleton lines={6} />
      </div>
    );
  }

  const { patient, summary, possibleDuplicates } = data;
  const gender = patient.gender ? patient.gender[0].toUpperCase() + patient.gender.slice(1) : null;
  const subtitle = [formatPhone(patient.phone), patient.age !== null || patient.dateOfBirth ? ageText(patient) : '', gender].filter(Boolean).join(' · ');

  return (
    <div className="page">
      <PageHeader
        title={patient.name}
        subtitle={subtitle}
        back={{ to: '/patients', label: 'Patients' }}
        actions={
          <>
            <button type="button" className="secondary" onClick={openEdit}>Edit patient</button>
            <Link className="btn" to={`/queue?patientId=${patient.id}`}>Create token</Link>
          </>
        }
      />

      {possibleDuplicates.length > 0 && (
        <div className="pp-notice" role="status">
          <strong>Possible duplicate:</strong> another record has the same phone number
          ({possibleDuplicates.map((d, i) => (
            <span key={d.id}>{i > 0 && ', '}<Link to={`/patients/${d.id}`}>{d.name}</Link></span>
          ))}). Check whether it is the same person. Records are never merged automatically.
        </div>
      )}

      <div className="stat-grid">
        <StatCard label="Total visits" value={summary.totalVisits} hint={`${summary.completedVisits} completed`} />
        <StatCard label="Last visit" value={summary.lastVisitDate ? formatDate(`${summary.lastVisitDate}T12:00:00+05:00`) : '-'} hint={summary.firstVisitDate ? `First visit ${formatDate(`${summary.firstVisitDate}T12:00:00+05:00`)}` : 'No visits yet'} />
        <StatCard
          label="Next appointment"
          value={summary.nextAppointment ? formatDate(`${summary.nextAppointment.date}T12:00:00+05:00`) : '-'}
          hint={summary.nextAppointment?.time ? formatTime(summary.nextAppointment.time) : 'None booked'}
        />
        <StatCard label="Total paid" value={rupees(summary.totalPaid)} hint={`${summary.paymentsCount} ${summary.paymentsCount === 1 ? 'payment' : 'payments'}`} />
        {isAdmin && summary.prescriptionsCount !== null && <StatCard label="Prescriptions" value={summary.prescriptionsCount} />}
      </div>

      <section className="card" aria-labelledby="pp-details-title">
        <h2 id="pp-details-title">Patient details</h2>
        <div className="pp-details">
          <dl>
            <h3 className="pf-subhead">Personal</h3>
            <Detail label="Full name">{patient.name}</Detail>
            <Detail label="Date of birth">{patient.dateOfBirth ? formatBirthDate(patient.dateOfBirth) : <span className="muted">Not saved</span>}</Detail>
            <Detail label="Age">{patient.age !== null || patient.dateOfBirth ? ageText(patient) : <span className="muted">Not saved</span>}</Detail>
            <Detail label="Gender">{gender ?? <span className="muted">Not saved</span>}</Detail>
            <Detail label="Registered">{formatDate(patient.createdAt)}</Detail>
          </dl>
          <dl>
            <h3 className="pf-subhead">Contact</h3>
            <Detail label="Phone">{formatPhone(patient.phone)}</Detail>
            <Detail label="Address">{patient.address ? <span className="pp-pre">{patient.address}</span> : <span className="muted">Not saved</span>}</Detail>
          </dl>
          <dl>
            <h3 className="pf-subhead">Emergency contact</h3>
            {patient.emergencyContact ? (
              <>
                <Detail label="Name">{patient.emergencyContact.name}</Detail>
                <Detail label="Phone">{formatPhone(patient.emergencyContact.phone)}</Detail>
                {patient.emergencyContact.relation && <Detail label="Relation">{patient.emergencyContact.relation}</Detail>}
              </>
            ) : (
              <p className="muted">Not saved. Use "Edit patient" to add one.</p>
            )}
          </dl>
        </div>
      </section>

      <section className="card mt" aria-label="Patient history">
        <div className="pp-tabs" role="tablist" aria-label="Patient history sections">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              id={`pp-tab-${t.key}`}
              aria-selected={tab === t.key}
              aria-controls="pp-panel"
              className={`pp-tab${tab === t.key ? ' on' : ''}`}
              onClick={() => chooseTab(t.key)}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div id="pp-panel" role="tabpanel" aria-labelledby={`pp-tab-${tab}`} className="pp-panel">
          {tab === 'visits' && <VisitsTab patientId={patient.id} onOpenReceipt={setReceipt} />}
          {tab === 'prescriptions' && isAdmin && <PrescriptionsTab patientId={patient.id} />}
          {tab === 'appointments' && <PatientAppointments patientId={patient.id} today={todayDay()} />}
          {tab === 'payments' && <PaymentsTab patientId={patient.id} onOpenReceipt={setReceipt} />}
        </div>
        {tab === 'visits' && !isAdmin && (
          <p className="muted mt-sm">Medical notes and prescriptions are only shown to the admin and the treating doctor.</p>
        )}
      </section>

      {receipt !== null && <ReceiptView receiptNumber={receipt} onClose={closeReceipt} />}

      <Drawer open={editing} title="Edit patient" onClose={closeEdit}>
        <form onSubmit={onSave} noValidate>
          <p className="muted form-note"><span className="req">*</span> required</p>
          <PatientFields form={form} errors={errors} onChange={setForm} idPrefix="pedit" />
          {formError && <div className="error" role="alert">{formError}</div>}
          <div className="row-actions mt">
            <button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save changes'}</button>
            <button type="button" className="secondary" disabled={busy} onClick={closeEdit}>Cancel</button>
          </div>
        </form>
      </Drawer>
    </div>
  );
}
