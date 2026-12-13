import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { Clinic, useAuth } from '../AuthContext';
import '../settings.css';
import { WeekDay, WorkingDay } from '../types';
import { ErrorBanner, FormField, LoadingSkeleton, PageHeader, useToast } from '../ui';

const DAY_LABEL: Record<WeekDay, string> = {
  mon: 'Monday',
  tue: 'Tuesday',
  wed: 'Wednesday',
  thu: 'Thursday',
  fri: 'Friday',
  sat: 'Saturday',
  sun: 'Sunday',
};

interface FormState {
  name: string;
  phone: string;
  address: string;
  minutes: string; // kept as text while typing
  fee: string;
  hours: WorkingDay[];
  logoUrl: string; currency: 'PKR' | 'USD' | 'EUR' | 'GBP'; timezone: string; appointmentLeadDays: string;
  receiptFooter: string; prescriptionFooter: string;
  notifications: NonNullable<Clinic['settings']>['notifications'];
}

type Errors = {
  name?: string;
  phone?: string;
  address?: string;
  minutes?: string;
  fee?: string;
  hours: Partial<Record<WeekDay, string>>; logoUrl?: string; appointmentLeadDays?: string;
};

function toForm(c: Clinic): FormState {
  const s = c.settings;
  return {
    name: c.name,
    phone: c.phone ?? '',
    address: c.address ?? '',
    minutes: String(s?.defaultConsultMinutes ?? 10),
    fee: String(s?.doctorFee ?? 0),
    hours: (s?.workingHours ?? []).map((d) => ({ ...d })),
    logoUrl: s?.logoUrl ?? '', currency: s?.currency ?? 'PKR', timezone: s?.timezone ?? 'Asia/Karachi',
    appointmentLeadDays: String(s?.appointmentLeadDays ?? 90), receiptFooter: s?.receiptFooter ?? '', prescriptionFooter: s?.prescriptionFooter ?? '',
    notifications: { appointmentReminders: true, paymentAlerts: true, queueUpdates: true, whatsappAppointments: true, whatsappReminders: true, whatsappFollowUps: true, whatsappQueueUpdates: true, whatsappTemplates: {}, ...s?.notifications, whatsappTemplates: { ...s?.notifications?.whatsappTemplates } },
  };
}

const isWholeNumber = (t: string) => /^\d+$/.test(t.trim());

/** Same limits as the server (clinic.schema.ts), so mistakes are caught before sending. */
function validate(f: FormState): Errors {
  const e: Errors = { hours: {} };
  if (f.name.trim().length < 2) e.name = 'Enter the clinic name (at least 2 letters).';
  if (f.phone.trim().length < 7 || f.phone.trim().length > 20) e.phone = 'Enter a phone number (7 to 20 characters).';
  if (f.address.trim().length < 2) e.address = 'Enter the clinic address.';

  const minutes = Number(f.minutes);
  if (!isWholeNumber(f.minutes) || minutes < 1 || minutes > 120) e.minutes = 'Enter a whole number from 1 to 120.';

  const fee = Number(f.fee);
  if (!isWholeNumber(f.fee) || fee > 1_000_000) e.fee = 'Enter the fee in whole rupees, from 0 to 1,000,000.';

  if (f.logoUrl && !/^https:\/\//i.test(f.logoUrl)) e.logoUrl = 'Use a secure https:// image URL.';
  if (!isWholeNumber(f.appointmentLeadDays) || Number(f.appointmentLeadDays) < 1 || Number(f.appointmentLeadDays) > 90) e.appointmentLeadDays = 'Enter 1 to 90 days.';
  for (const d of f.hours) {
    if (d.isOpen && (!d.open || !d.close)) e.hours[d.day] = 'Set both times.';
    else if (d.isOpen && d.close <= d.open) e.hours[d.day] = 'Closing time must be after opening time.';
  }
  return e;
}

const hasErrors = (e: Errors) => Object.values({ ...e, hours: undefined }).some(Boolean) || Object.keys(e.hours).length > 0;

/** Admin only: clinic details, consultation length, doctor fee and weekly working hours. */
export default function ClinicSettings() {
  const { updateClinic } = useAuth();
  const toast = useToast();

  const [saved, setSaved] = useState<FormState | null>(null); // what the server has now
  const [form, setForm] = useState<FormState | null>(null); // what is on screen
  const [errors, setErrors] = useState<Errors>({ hours: {} });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api<{ clinic: Clinic }>('/clinic/settings');
      const next = toForm(data.clinic);
      setSaved(next);
      setForm(next);
      setLoadError('');
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not load the settings');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const dirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(saved), [form, saved]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => (f ? { ...f, [key]: value } : f));

  const setDay = (day: WeekDay, change: Partial<WorkingDay>) =>
    setForm((f) => (f ? { ...f, hours: f.hours.map((d) => (d.day === day ? { ...d, ...change } : d)) } : f));

  const copyMonday = () =>
    setForm((f) => {
      const mon = f?.hours.find((d) => d.day === 'mon');
      if (!f || !mon) return f;
      return { ...f, hours: f.hours.map((d) => ({ ...d, isOpen: mon.isOpen, open: mon.open, close: mon.close })) };
    });

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const found = validate(form);
    setErrors(found);
    setFormError('');
    if (hasErrors(found)) return;

    setSaving(true);
    try {
      const data = await api<{ clinic: Clinic }>('/clinic/settings', {
        method: 'PATCH',
        body: {
          name: form.name.trim(),
          phone: form.phone.trim(),
          address: form.address.trim(),
          defaultConsultMinutes: Number(form.minutes),
          doctorFee: Number(form.fee),
          workingHours: form.hours,
          logoUrl: form.logoUrl.trim(), currency: form.currency, timezone: form.timezone, appointmentLeadDays: Number(form.appointmentLeadDays),
          receiptFooter: form.receiptFooter.trim(), prescriptionFooter: form.prescriptionFooter.trim(), notifications: form.notifications,
        },
      });
      const next = toForm(data.clinic);
      setSaved(next);
      setForm(next);
      updateClinic(data.clinic);
      toast.success('Clinic settings saved.');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save the settings');
    } finally {
      setSaving(false);
    }
  };

  const header = <PageHeader title="Clinic Settings" subtitle="Your clinic details, opening hours, consultation length and fee." />;

  if (loading) {
    return (
      <div className="page">
        {header}
        <div className="card"><LoadingSkeleton lines={5} /></div>
      </div>
    );
  }
  if (loadError || !form) {
    return (
      <div className="page">
        {header}
        <ErrorBanner message={loadError || 'Could not load the settings'} onRetry={load} />
      </div>
    );
  }

  return (
    <div className="page">
      {header}
      <form className="settings-form" onSubmit={onSubmit} noValidate>
        <section className="card">
          <h2>Clinic details</h2>
          <div className="form-grid">
            <FormField label="Clinic name" required error={errors.name}>
              <input value={form.name} maxLength={100} onChange={(e) => set('name', e.target.value)} />
            </FormField>
            <FormField label="Phone" required error={errors.phone}>
              <input value={form.phone} maxLength={20} inputMode="tel" onChange={(e) => set('phone', e.target.value)} />
            </FormField>
          </div>
          <FormField label="Address" required error={errors.address}>
            <input value={form.address} maxLength={200} onChange={(e) => set('address', e.target.value)} />
          </FormField>
        </section>

        <section className="card">
          <h2>Consultation and fee</h2>
          <div className="form-grid">
            <FormField
              label="Default consultation (minutes)"
              required
              hint="Used for the patient's waiting time until enough visits are finished today."
              error={errors.minutes}
            >
              <input value={form.minutes} inputMode="numeric" onChange={(e) => set('minutes', e.target.value)} />
            </FormField>
            <FormField label="Doctor fee (Rs)" required hint="Whole rupees. Used only for a doctor who has no fee of their own. Set each doctor's fee in Staff & Access." error={errors.fee}>
              <input value={form.fee} inputMode="numeric" onChange={(e) => set('fee', e.target.value)} />
            </FormField>
          </div>
        </section>

        <section className="card">
          <h2>Branding and documents</h2>
          <FormField label="Clinic logo URL" optional error={errors.logoUrl} hint="Use a secure HTTPS image link. Leave empty to use text branding.">
            <input value={form.logoUrl} maxLength={500} onChange={(e) => set('logoUrl', e.target.value)} placeholder="https://example.com/clinic-logo.png" />
          </FormField>
          <div className="form-grid">
            <FormField label="Currency">
              <select value={form.currency} onChange={(e) => set('currency', e.target.value as FormState['currency'])}>
                <option value="PKR">PKR — Pakistani Rupee</option><option value="USD">USD — US Dollar</option><option value="EUR">EUR — Euro</option><option value="GBP">GBP — Pound Sterling</option>
              </select>
            </FormField>
            <FormField label="Clinic time zone" hint="Stored for clinic configuration; existing date and queue calculations currently remain Pakistan time.">
              <select value={form.timezone} onChange={(e) => set('timezone', e.target.value)}>
                <option value="Asia/Karachi">Asia/Karachi</option><option value="Europe/Berlin">Europe/Berlin</option><option value="Europe/Rome">Europe/Rome</option><option value="UTC">UTC</option>
              </select>
            </FormField>
            <FormField label="Appointment booking window (days)" error={errors.appointmentLeadDays}>
              <input type="number" min="1" max="90" value={form.appointmentLeadDays} onChange={(e) => set('appointmentLeadDays', e.target.value)} />
            </FormField>
          </div>
          <FormField label="Receipt footer" optional>
            <textarea maxLength={300} value={form.receiptFooter} onChange={(e) => set('receiptFooter', e.target.value)} rows={2} />
          </FormField>
          <FormField label="Prescription footer" optional>
            <textarea maxLength={300} value={form.prescriptionFooter} onChange={(e) => set('prescriptionFooter', e.target.value)} rows={2} />
          </FormField>
        </section>

        <section className="card">
          <h2>Notification preferences</h2>
          <label className="day-check"><input type="checkbox" checked={form.notifications.appointmentReminders} onChange={(e) => set('notifications', { ...form.notifications, appointmentReminders: e.target.checked })} /> Appointment reminders</label>
          <label className="day-check"><input type="checkbox" checked={form.notifications.paymentAlerts} onChange={(e) => set('notifications', { ...form.notifications, paymentAlerts: e.target.checked })} /> Payment alerts</label>
          <label className="day-check"><input type="checkbox" checked={form.notifications.queueUpdates} onChange={(e) => set('notifications', { ...form.notifications, queueUpdates: e.target.checked })} /> Queue updates</label>
          <h3>Manual WhatsApp messages</h3>
          <p className="muted">These switches control which WhatsApp message links staff can use. WhatsApp opens with text filled in; a staff member must press Send.</p>
          {([['whatsappAppointments', 'Appointment confirmations, reschedules and cancellations'], ['whatsappReminders', 'Appointment reminders'], ['whatsappFollowUps', 'Follow-up reminders'], ['whatsappQueueUpdates', 'Queue and token updates']] as const).map(([key, label]) => (
            <label className="day-check" key={key}><input type="checkbox" checked={form.notifications[key]} onChange={(e) => set('notifications', { ...form.notifications, [key]: e.target.checked })} /> {label}</label>
          ))}
          <h3>WhatsApp message templates</h3>
          <p className="muted">Available placeholders: {'{patientName}'}, {'{clinicName}'}, {'{doctorName}'}, {'{date}'}, {'{time}'}, {'{tokenNumber}'}, {'{trackingLink}'}, {'{followUpDate}'}. Keep medical details out of messages.</p>
          {([['appointmentConfirmation','Appointment confirmation'],['appointmentReminder','Appointment reminder'],['appointmentRescheduled','Rescheduled appointment'],['appointmentCancelled','Appointment cancellation'],['followUp','Follow-up reminder'],['tokenUpdate','Token / queue update']] as const).map(([key,label]) => (
            <FormField key={key} label={label} optional><textarea maxLength={500} rows={2} value={form.notifications.whatsappTemplates?.[key] ?? ''} onChange={(e) => set('notifications', { ...form.notifications, whatsappTemplates: { ...form.notifications.whatsappTemplates, [key]: e.target.value } })} /></FormField>
          ))}
          <p className="muted">Delivery/read tracking is not available with manual wa.me links. The app cannot know whether a message was sent, delivered or read. Automatic scheduled sending also requires a WhatsApp Business API integration, which is not part of this setup.</p>
        </section>

        <section className="card">
          <h2>Working hours</h2>
          <p className="muted">Untick a day when the clinic is closed. Times are in 24-hour format, clinic time.</p>
          <div className="hours-list">
            {form.hours.map((d) => (
              <div key={d.day} className={`hours-row ${d.isOpen ? '' : 'closed'}`}>
                <label className="day-check">
                  <input type="checkbox" checked={d.isOpen} onChange={(e) => setDay(d.day, { isOpen: e.target.checked })} />
                  {DAY_LABEL[d.day]}
                </label>
                {d.isOpen ? (
                  <>
                    <div className="time-field">
                      <span>Opens</span>
                      <input
                        type="time"
                        aria-label={`${DAY_LABEL[d.day]} opening time`}
                        value={d.open}
                        onChange={(e) => setDay(d.day, { open: e.target.value })}
                      />
                    </div>
                    <div className="time-field">
                      <span>Closes</span>
                      <input
                        type="time"
                        aria-label={`${DAY_LABEL[d.day]} closing time`}
                        value={d.close}
                        onChange={(e) => setDay(d.day, { close: e.target.value })}
                      />
                    </div>
                  </>
                ) : (
                  <span className="closed-text">Closed</span>
                )}
                {errors.hours[d.day] && (
                  <div className="field-error hours-error" role="alert">{errors.hours[d.day]}</div>
                )}
              </div>
            ))}
          </div>
          <div className="mt-sm">
            <button type="button" className="secondary small" onClick={copyMonday}>Copy Monday to all days</button>
          </div>
        </section>

        {formError && <ErrorBanner message={formError} />}

        <div className="settings-actions">
          <button type="submit" disabled={saving || !dirty}>{saving ? 'Saving...' : 'Save settings'}</button>
          {dirty && !saving && (
            <button type="button" className="secondary" onClick={() => { setForm(saved); setErrors({ hours: {} }); setFormError(''); }}>
              Undo changes
            </button>
          )}
          {!dirty && <p className="muted">All changes are saved.</p>}
        </div>
      </form>
    </div>
  );
}
