import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '../api';
import { formatDay, formatPhone, isValidPkMobile, normalizePhone } from '../format';
import { Appointment, AppointmentStatus, Doctor, Patient, Visit } from '../types';
import AppointmentCalendar from '../components/AppointmentCalendar';
import DoctorSchedule from '../components/DoctorSchedule';
import WaitingList from '../components/WaitingList';
import { useAuth } from '../AuthContext';
import { clinicWhatsAppUrl } from '../whatsapp';
import SlotSelect from '../components/SlotSelect';
import '../phase5.css';
import { Column, ConfirmDialog, DataTable, FormField, Modal, PageHeader, useToast } from '../ui';

// "Today" in clinic time (Pakistan), the same rule as the server.
const todayDay = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// "converted" is the saved status. People see it as "Checked in".
const STATUS_LABEL: Record<AppointmentStatus, string> = { booked: 'Booked', converted: 'Checked in', cancelled: 'Cancelled' };
// Reuse the existing badge colours: booked = waiting (blue), converted = done (green).
type View = 'today' | 'upcoming' | 'past' | 'all';
const VIEWS: { key: View; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'upcoming', label: 'Upcoming' },
  { key: 'past', label: 'Past' },
  { key: 'all', label: 'All' },
];

/** The date range the server is asked for. Past, today and upcoming never overlap. */
function rangeFor(view: View, today: string): { from: string; to: string } {
  if (view === 'today') return { from: today, to: today };
  if (view === 'upcoming') return { from: addDays(today, 1), to: addDays(today, 90) };
  if (view === 'past') return { from: addDays(today, -90), to: addDays(today, -1) };
  return { from: addDays(today, -90), to: addDays(today, 90) };
}

const emptyNew = { name: '', phone: '', age: '', gender: '' };
const STATUS_STYLE: Record<AppointmentStatus, string> = { booked: 'waiting', converted: 'done', cancelled: 'cancelled' };

const formatTime = (t: string) => {
  if (!t) return 'Any time';
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

export default function Appointments() {
  const toast = useToast();
  const { user, clinic } = useAuth();
  const [scheduleVersion, setScheduleVersion] = useState(0);
  const [workspaceTab, setWorkspaceTab] = useState<'calendar' | 'all' | 'book'>('calendar');
  const today = todayDay();

  const [doctors, setDoctors] = useState<Doctor[]>([]);

  // Booking form
  const [patientSearch, setPatientSearch] = useState('');
  const [matches, setMatches] = useState<Patient[]>([]);
  const [selected, setSelected] = useState<Patient | null>(null);
  const [doctorId, setDoctorId] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  // Rescheduling
  const [moving, setMoving] = useState<Appointment | null>(null);
  const [move, setMove] = useState({ date: '', time: '', reason: '' });
  const [moveError, setMoveError] = useState('');
  const [moveBusy, setMoveBusy] = useState(false);

  // "Add new patient" pop-up
  const [showNew, setShowNew] = useState(false);
  const [newForm, setNewForm] = useState(emptyNew);
  const [newErrors, setNewErrors] = useState<Partial<Record<keyof typeof emptyNew, string>>>({});
  const [newError, setNewError] = useState('');
  const [newBusy, setNewBusy] = useState(false);
  const [existing, setExisting] = useState<Patient | null>(null); // a saved patient with the same phone

  // List
  const [items, setItems] = useState<Appointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [doctorFilter, setDoctorFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [view, setView] = useState<View>('today');

  // Cancel confirmation and the row that is being turned into a token
  const [pending, setPending] = useState<Appointment | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [checkingInId, setCheckingInId] = useState('');

  useEffect(() => {
    api<{ doctors: Doctor[] }>('/doctors')
      .then((data) => {
        setDoctors(data.doctors);
        if (data.doctors.length === 1) setDoctorId(data.doctors[0].id);
      })
      .catch((err) => setFormError(err instanceof Error ? err.message : 'Could not load doctors'));
  }, []);

  // Search patients while the receptionist types.
  useEffect(() => {
    const q = patientSearch.trim();
    if (selected || q.length < 2) {
      setMatches([]);
      return;
    }
    let ignore = false;
    const timer = setTimeout(async () => {
      try {
        const data = await api<{ patients: Patient[] }>(`/patients?search=${encodeURIComponent(q)}`);
        if (!ignore) setMatches(data.patients);
      } catch {
        if (!ignore) setMatches([]);
      }
    }, 300);
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [patientSearch, selected]);

  const load = useCallback(async () => {
    try {
      const { from, to } = rangeFor(view, today);
      const params = new URLSearchParams({ from, to });
      if (doctorFilter) params.set('doctorId', doctorFilter);
      if (statusFilter) params.set('status', statusFilter);
      const data = await api<{ appointments: Appointment[] }>(`/appointments?${params.toString()}`);
      // Past appointments: newest first. The others: soonest first (the server order).
      setItems(view === 'past' ? [...data.appointments].reverse() : data.appointments);
      setListError('');
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Could not load appointments');
    } finally {
      setLoading(false);
    }
  }, [view, today, doctorFilter, statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const onBook = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!selected) return setFormError('Choose a saved patient from the list first.');
    if (!doctorId) return setFormError('Choose a doctor.');
    if (!date) return setFormError('Choose a date.');
    if (date <= today) return setFormError('Pick a future date. For today, create a token.');
    setFormError('');
    setBusy(true);
    try {
      await api('/appointments', {
        method: 'POST',
        body: { patientId: selected.id, doctorId, date, ...(time ? { time } : {}), note: note.trim() },
      });
      toast.success(`Appointment booked for ${selected.name} on ${formatDay(date)}.`);
      setSelected(null);
      setPatientSearch('');
      setDate('');
      setTime('');
      setNote('');
      if (view === 'upcoming') await load();
      else setView('upcoming'); // the list reloads by itself and shows the new booking
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not book the appointment');
    } finally {
      setBusy(false);
    }
  };

  const checkIn = async (a: Appointment) => {
    if (checkingInId) return;
    setCheckingInId(a.id);
    try {
      const data = await api<{ visit: Visit }>(`/appointments/${a.id}/check-in`, { method: 'POST' });
      toast.success(`${a.patient?.name ?? 'The patient'} is checked in. Token #${data.visit.tokenNumber}. See it in Tokens & Queue.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not check in the patient');
    } finally {
      setCheckingInId('');
      await load();
    }
  };

  // ---- Add a new patient without leaving this page ----
  const openNew = () => {
    // If the receptionist typed a name in the search box, start with it.
    const typed = patientSearch.trim();
    setNewForm({ ...emptyNew, name: /\d/.test(typed) ? '' : typed, phone: /\d/.test(typed) ? typed : '' });
    setNewErrors({});
    setNewError('');
    setExisting(null);
    setShowNew(true);
  };
  const closeNew = useCallback(() => !newBusy && setShowNew(false), [newBusy]);

  const useExisting = (p: Patient) => {
    setSelected(p);
    setShowNew(false);
    toast.info(`${p.name} was selected.`);
  };

  /** Looks for a saved patient with exactly this phone number (names are never used to match). */
  const findByPhone = async (phone: string): Promise<Patient | null> => {
    const data = await api<{ patients: Patient[] }>(`/patients?search=${encodeURIComponent(phone)}`);
    return data.patients.find((p) => p.phone === phone) ?? null;
  };

  const onSaveNew = async (e: FormEvent) => {
    e.preventDefault();
    if (newBusy) return;
    const found: typeof newErrors = {};
    if (newForm.name.trim().length < 2) found.name = 'Enter the patient name (at least 2 letters).';
    if (!newForm.phone.trim()) found.phone = 'Phone number is required.';
    else if (!isValidPkMobile(newForm.phone)) found.phone = 'Enter a valid mobile number, like 0321 1234567.';
    if (newForm.age !== '') {
      const n = Number(newForm.age);
      if (!Number.isInteger(n) || n < 0 || n > 120) found.age = 'Age must be a whole number from 0 to 120.';
    }
    setNewErrors(found);
    setNewError('');
    setExisting(null);
    if (Object.keys(found).length > 0) return;

    setNewBusy(true);
    try {
      // 1) Is this phone number already saved? Then show that patient. Never create a second one.
      const same = await findByPhone(normalizePhone(newForm.phone));
      if (same) {
        setExisting(same);
        return;
      }
      // 2) New phone number: save the patient with the normal patient API.
      const body = {
        name: newForm.name.trim(),
        phone: newForm.phone.trim(),
        ...(newForm.age !== '' ? { age: Number(newForm.age) } : {}),
        ...(newForm.gender ? { gender: newForm.gender } : {}),
      };
      const data = await api<{ patient: Patient }>('/patients', { method: 'POST', body });
      setSelected(data.patient);
      setShowNew(false);
      toast.success(`${data.patient.name} was added and selected.`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        // Someone saved the same phone a moment ago: show that patient.
        try {
          const same = await findByPhone(normalizePhone(newForm.phone));
          if (same) {
            setExisting(same);
            return;
          }
        } catch {
          /* fall through to the plain message */
        }
      }
      setNewError(err instanceof Error ? err.message : 'Could not save the patient');
    } finally {
      setNewBusy(false);
    }
  };

  const confirmCancel = async () => {
    if (!pending) return;
    setActionBusy(true);
    try {
      await api(`/appointments/${pending.id}/cancel`, { method: 'PATCH' });
      toast.success('Appointment cancelled.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not cancel the appointment');
    } finally {
      setActionBusy(false);
      setPending(null);
      await load();
    }
  };

  const openMove = (a: Appointment) => {
    setMove({ date: '', time: '', reason: '' });
    setMoveError('');
    setMoving(a);
  };

  const onMove = async (e: FormEvent) => {
    e.preventDefault();
    if (!moving || moveBusy) return;
    if (!move.date || move.reason.trim().length < 3) return setMoveError('Choose a new date and write a short reason.');
    setMoveBusy(true);
    try {
      await api(`/appointments/${moving.id}/reschedule`, {
        method: 'PATCH',
        body: { date: move.date, reason: move.reason.trim(), ...(move.time ? { time: move.time } : {}) },
      });
      toast.success('Appointment rescheduled.');
      setMoving(null);
      await load();
    } catch (err) {
      setMoveError(err instanceof Error ? err.message : 'Could not reschedule');
    } finally {
      setMoveBusy(false);
    }
  };

  const appointmentWhatsApp = (a: Appointment, kind: 'confirmation' | 'reminder' | 'rescheduled' | 'cancelled') => {
    if (!a.patient) return null;
    const n = clinic?.settings?.notifications;
    if (kind === 'reminder' && n?.whatsappReminders === false) return null;
    if (kind !== 'reminder' && n?.whatsappAppointments === false) return null;
    const key = ({ confirmation: 'appointmentConfirmation', reminder: 'appointmentReminder', rescheduled: 'appointmentRescheduled', cancelled: 'appointmentCancelled' } as const)[kind];
    const dateText = formatDay(a.date); const timeText = formatTime(a.time);
    const fallback = ({
      confirmation: `Hello {patientName}, your appointment at {clinicName} is confirmed for {date} at {time} with {doctorName}.`,
      reminder: `Hello {patientName}, this is a reminder of your appointment at {clinicName} on {date} at {time} with {doctorName}.`,
      rescheduled: `Hello {patientName}, your appointment at {clinicName} has been rescheduled to {date} at {time} with {doctorName}.`,
      cancelled: `Hello {patientName}, your appointment at {clinicName} on {date} at {time} has been cancelled. Please contact the clinic if you need a new time.`,
    } as const)[kind];
    return clinicWhatsAppUrl(a.patient.phone, n?.whatsappTemplates?.[key], fallback, { patientName: a.patient.name, clinicName: clinic?.name ?? 'the clinic', doctorName: a.doctor?.name ?? 'the doctor', date: dateText, time: timeText, tokenNumber: a.tokenNumber == null ? '' : String(a.tokenNumber), trackingLink: '' });
  };

  const columns: Column<Appointment>[] = [
    { key: 'date', header: 'Date', render: (a) => <>{formatDay(a.date)}{a.date === today && <div className="muted">Today</div>}</> },
    { key: 'time', header: 'Time', render: (a) => formatTime(a.time) },
    {
      key: 'patient',
      header: 'Patient',
      render: (a) => (
        <>
          {a.patient?.name ?? 'Unknown'}
          {a.patient && <div className="muted">{formatPhone(a.patient.phone)}</div>}
        </>
      ),
    },
    { key: 'doctor', header: 'Doctor', render: (a) => a.doctor?.name ?? 'Unknown' },
    { key: 'token', header: 'Token', render: (a) => (a.tokenNumber !== null ? <span className="token-number">#{a.tokenNumber}</span> : '-') },
    { key: 'note', header: 'Note', render: (a) => a.note || '-' },
    {
      key: 'status',
      header: 'Status',
      render: (a) =>
        a.status === 'booked' && a.date < today ? (
          <span className="status no_show">Missed</span>
        ) : (
          <span className={`status ${STATUS_STYLE[a.status]}`}>{STATUS_LABEL[a.status]}</span>
        ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (a) =>
        a.status === 'booked' ? (
          <div className="row-actions">
            {appointmentWhatsApp(a, 'confirmation') && <a className="whatsapp" href={appointmentWhatsApp(a, 'confirmation')!} target="_blank" rel="noopener noreferrer">Confirmation</a>}
            {appointmentWhatsApp(a, 'reminder') && <a className="whatsapp" href={appointmentWhatsApp(a, 'reminder')!} target="_blank" rel="noopener noreferrer">Reminder</a>}
            {a.reschedules?.length ? appointmentWhatsApp(a, 'rescheduled') && <a className="whatsapp" href={appointmentWhatsApp(a, 'rescheduled')!} target="_blank" rel="noopener noreferrer">Reschedule update</a> : null}
            {a.date === today && (
              <button type="button" className="small" disabled={!!checkingInId} onClick={() => checkIn(a)}>
                {checkingInId === a.id ? 'Checking in...' : 'Check In'}
              </button>
            )}
            <button type="button" className="small secondary" onClick={() => openMove(a)}>Reschedule</button>
            <button type="button" className="small danger" onClick={() => setPending(a)}>Cancel</button>
          </div>
        ) : a.status === 'cancelled' ? (
          appointmentWhatsApp(a, 'cancelled') ? <a className="whatsapp" href={appointmentWhatsApp(a, 'cancelled')!} target="_blank" rel="noopener noreferrer">Cancellation</a> : null
        ) : a.status === 'converted' ? (
          <Link className="btn small secondary" to="/queue">Open queue</Link>
        ) : null,
    },
  ];

  return (
    <div className="page">
      <PageHeader title="Appointments" subtitle="Manage upcoming visits, check patients in and book future appointments." />
      <div className="workspace-tabs no-print" role="tablist" aria-label="Appointment sections">
        {([{ id: 'calendar', label: 'Calendar' }, { id: 'all', label: 'All appointments' }, { id: 'book', label: 'Book appointment' }] as const).map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={workspaceTab === item.id} className={`workspace-tab ${workspaceTab === item.id ? 'active' : ''}`} onClick={() => setWorkspaceTab(item.id)}>{item.label}</button>
        ))}
      </div>

      {workspaceTab === 'book' && <section className="card" aria-labelledby="book-title">
        <h2 id="book-title">Book an appointment</h2>
        <form onSubmit={onBook} noValidate>
          <div className="form-grid token-form">
            <div className="field">
              <label htmlFor="a-patient">Patient<span className="req" aria-hidden="true"> *</span></label>
              {selected ? (
                <div className="selected-box">
                  <span><strong>{selected.name}</strong> · {formatPhone(selected.phone)}</span>
                  <button type="button" className="small secondary" onClick={() => setSelected(null)}>Change</button>
                </div>
              ) : (
                <>
                  <input
                    id="a-patient"
                    placeholder="Type a name or phone number"
                    value={patientSearch}
                    onChange={(e) => setPatientSearch(e.target.value)}
                    autoComplete="off"
                  />
                  {matches.length > 0 && (
                    <div className="match-list">
                      {matches.map((p) => (
                        <button type="button" key={p.id} className="match-item" onClick={() => setSelected(p)}>
                          {p.name} · {formatPhone(p.phone)}
                        </button>
                      ))}
                    </div>
                  )}
                  {patientSearch.trim().length >= 2 && matches.length === 0 && (
                    <p className="muted mt-sm">No patient found.</p>
                  )}
                  <div className="mt-sm">
                    <button type="button" className="small secondary" onClick={openNew}>Add new patient</button>
                  </div>
                </>
              )}
            </div>
            <FormField label="Doctor" htmlFor="a-doctor" required>
              <select value={doctorId} onChange={(e) => setDoctorId(e.target.value)}>
                <option value="">Choose a doctor</option>
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                    {d.speciality ? ` (${d.speciality})` : ''}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Date" htmlFor="a-date" required>
              <input type="date" min={addDays(today, 1)} max={addDays(today, 90)} value={date} onChange={(e) => setDate(e.target.value)} />
            </FormField>
            <div className="field">
              <label htmlFor="a-time">Time (optional)</label>
              <SlotSelect id="a-time" doctorId={doctorId} date={date} value={time} onChange={setTime} refresh={`${scheduleVersion}:${items.map((a) => a.id + a.status + a.date + a.time).join()}`} />
            </div>
            <FormField label="Note" htmlFor="a-note" optional>
              <input maxLength={200} placeholder="For example: follow-up" value={note} onChange={(e) => setNote(e.target.value)} />
            </FormField>
          </div>
          {doctors.length === 0 && <p className="muted mt-sm">No doctors yet. The admin must add a doctor in Staff accounts.</p>}
          {formError && <div className="error" role="alert">{formError}</div>}
          <div className="mt">
            <button type="submit" disabled={busy}>{busy ? 'Booking...' : 'Book appointment'}</button>
          </div>
        </form>
      </section>}

      {workspaceTab === 'all' && <section className="card mt" aria-labelledby="list-title">
        <div className="toolbar">
          <div>
            <h2 id="list-title">Booked appointments</h2>
            <button type="button" className="small secondary" onClick={() => load()}>Refresh</button>
          </div>
          <div className="filters">
            <div>
              <label htmlFor="al-doctor">Doctor</label>
              <select id="al-doctor" value={doctorFilter} onChange={(e) => setDoctorFilter(e.target.value)}>
                <option value="">All doctors</option>
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="al-status">Status</label>
              <select id="al-status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="">All statuses</option>
                {(Object.keys(STATUS_LABEL) as AppointmentStatus[]).map((s) => (
                  <option key={s} value={s}>{STATUS_LABEL[s]}</option>
                ))}
              </select>
            </div>
          </div>
        </div>
        <div className="status-counts mt" role="group" aria-label="Show appointments">
          {VIEWS.map((v) => (
            <button key={v.key} type="button" className="small secondary" aria-pressed={view === v.key} onClick={() => setView(v.key)}>
              {v.label}
            </button>
          ))}
        </div>
        <div className="mt">
          <DataTable
            columns={columns}
            rows={items}
            rowKey={(a) => a.id}
            loading={loading}
            error={listError}
            onRetry={load}
            caption="Appointments"
            empty={{ title: 'No appointments found', text: 'Book one above, or choose another view or filter. Past and upcoming show up to 90 days.' }}
          />
        </div>
      </section>}

      {workspaceTab === 'calendar' && <>
        <WaitingList patientId={selected?.id} doctorId={doctorId} date={date} refresh={items} />
        <AppointmentCalendar today={today} doctors={doctors} refresh={items} />
        {user?.role === 'admin' && <DoctorSchedule doctors={doctors} onSaved={() => setScheduleVersion((n) => n + 1)} />}
      </>}

      <Modal open={showNew} title="Add new patient" onClose={closeNew} busy={newBusy}>
        <form onSubmit={onSaveNew} noValidate>
          <p className="muted form-note"><span className="req">*</span> required</p>
          <FormField label="Name" htmlFor="n-name" required error={newErrors.name}>
            <input value={newForm.name} onChange={(e) => setNewForm({ ...newForm, name: e.target.value })} autoComplete="off" />
          </FormField>
          <FormField label="Phone" htmlFor="n-phone" required hint="Pakistan mobile, like 0321 1234567" error={newErrors.phone}>
            <input value={newForm.phone} onChange={(e) => { setNewForm({ ...newForm, phone: e.target.value }); setExisting(null); }} inputMode="tel" autoComplete="off" />
          </FormField>
          <FormField label="Age" htmlFor="n-age" optional error={newErrors.age}>
            <input type="number" min={0} max={120} value={newForm.age} onChange={(e) => setNewForm({ ...newForm, age: e.target.value })} />
          </FormField>
          <FormField label="Gender" htmlFor="n-gender" optional>
            <select value={newForm.gender} onChange={(e) => setNewForm({ ...newForm, gender: e.target.value })}>
              <option value="">Not set</option>
              <option value="male">Male</option>
              <option value="female">Female</option>
              <option value="other">Other</option>
            </select>
          </FormField>
          {existing && (
            <div className="selected-box mt" role="alert">
              <span>
                This phone number is already saved for <strong>{existing.name}</strong> · {formatPhone(existing.phone)}.
                <br />
                <span className="muted">A second patient with the same phone is not allowed.</span>
              </span>
              <button type="button" className="small" onClick={() => useExisting(existing)}>Use this patient</button>
            </div>
          )}
          {newError && <div className="error" role="alert">{newError}</div>}
          <div className="row-actions mt">
            <button type="submit" disabled={newBusy}>{newBusy ? 'Saving...' : 'Save and select'}</button>
            <button type="button" className="secondary" disabled={newBusy} onClick={closeNew}>Cancel</button>
          </div>
        </form>
      </Modal>

      <Modal open={!!moving} title="Reschedule appointment" onClose={() => !moveBusy && setMoving(null)} busy={moveBusy}>
        <form onSubmit={onMove} noValidate>
          <FormField label="New date" htmlFor="m-date" required>
            <input type="date" min={addDays(today, 1)} max={addDays(today, 90)} value={move.date} onChange={(e) => setMove((m) => ({ ...m, date: e.target.value }))} />
          </FormField>
          <div className="field">
            <label htmlFor="m-time">New time (optional)</label>
            <SlotSelect id="m-time" doctorId={moving?.doctor?.id ?? ''} date={move.date} excludeId={moving?.id} value={move.time} onChange={(t) => setMove((m) => ({ ...m, time: t }))} />
          </div>
          <FormField label="Reason" htmlFor="m-reason" required>
            <input maxLength={200} value={move.reason} onChange={(e) => setMove((m) => ({ ...m, reason: e.target.value }))} />
          </FormField>
          {moveError && <div className="error" role="alert">{moveError}</div>}
          <div className="row-actions mt">
            <button type="submit" disabled={moveBusy}>{moveBusy ? 'Saving...' : 'Save new time'}</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!pending}
        title="Cancel this appointment?"
        message={
          pending ? (
            <>
              Cancel the appointment of <strong>{pending.patient?.name ?? 'this patient'}</strong> on {formatDay(pending.date)}?
            </>
          ) : null
        }
        confirmLabel="Cancel appointment"
        cancelLabel="Keep it"
        danger
        busy={actionBusy}
        onConfirm={confirmCancel}
        onCancel={() => setPending(null)}
      />
    </div>
  );
}
