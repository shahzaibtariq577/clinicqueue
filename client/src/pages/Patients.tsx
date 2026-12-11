import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, ApiError, downloadFile } from '../api';
import { useAuth } from '../AuthContext';
import { formatPhone, isValidPkMobile } from '../format';
import PatientAppointments from '../components/PatientAppointments';
import { Patient } from '../types';
import { Column, DataTable, Drawer, FormField, PageHeader, SearchInput, useToast } from '../ui';

// "Today" in clinic time (Pakistan), the same rule as the server.
const todayDay = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const emptyForm = { name: '', phone: '', age: '', gender: '' };
type FormState = typeof emptyForm;
type Errors = Partial<Record<keyof FormState, string>>;

/** Checks the form in the browser first, with the same rules as the server. */
function validate(f: FormState): Errors {
  const e: Errors = {};
  if (f.name.trim().length < 2) e.name = 'Enter the patient name (at least 2 letters).';
  if (!f.phone.trim()) e.phone = 'Phone number is required.';
  else if (!isValidPkMobile(f.phone)) e.phone = 'Enter a valid mobile number, like 0321 1234567.';
  if (f.age !== '') {
    const n = Number(f.age);
    if (!Number.isInteger(n) || n < 0 || n > 120) e.age = 'Age must be a whole number from 0 to 120.';
  }
  return e;
}

function toBody(f: FormState) {
  return {
    name: f.name.trim(),
    phone: f.phone.trim(),
    ...(f.age !== '' ? { age: Number(f.age) } : {}),
    ...(f.gender ? { gender: f.gender } : {}),
  };
}

/** The four inputs. Used both in the "Add patient" panel and in the edit drawer. */
function PatientFields({ form, errors, onChange, idPrefix }: { form: FormState; errors: Errors; onChange: (f: FormState) => void; idPrefix: string }) {
  return (
    <>
      <FormField label="Name" htmlFor={`${idPrefix}-name`} required error={errors.name}>
        <input value={form.name} onChange={(e) => onChange({ ...form, name: e.target.value })} autoComplete="off" />
      </FormField>
      <FormField label="Phone" htmlFor={`${idPrefix}-phone`} required hint="Pakistan mobile, like 0321 1234567" error={errors.phone}>
        <input value={form.phone} onChange={(e) => onChange({ ...form, phone: e.target.value })} inputMode="tel" autoComplete="off" />
      </FormField>
      <FormField label="Age" htmlFor={`${idPrefix}-age`} optional error={errors.age}>
        <input type="number" min={0} max={120} value={form.age} onChange={(e) => onChange({ ...form, age: e.target.value })} />
      </FormField>
      <FormField label="Gender" htmlFor={`${idPrefix}-gender`} optional>
        <select value={form.gender} onChange={(e) => onChange({ ...form, gender: e.target.value })}>
          <option value="">Not set</option>
          <option value="male">Male</option>
          <option value="female">Female</option>
          <option value="other">Other</option>
        </select>
      </FormField>
    </>
  );
}

export default function Patients() {
  const toast = useToast();
  const { user } = useAuth();
  const canExport = user?.role === 'admin' || user?.role === 'receptionist';
  const [params, setParams] = useSearchParams();
  const [exporting, setExporting] = useState(false);

  const [patients, setPatients] = useState<Patient[]>([]);
  const [search, setSearch] = useState('');
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');

  // Add form
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  // Appointments drawer
  const [apptFor, setApptFor] = useState<Patient | null>(null);

  // Edit drawer
  const [editing, setEditing] = useState<Patient | null>(null);
  const [editForm, setEditForm] = useState(emptyForm);
  const [editErrors, setEditErrors] = useState<Errors>({});
  const [editError, setEditError] = useState('');
  const [editBusy, setEditBusy] = useState(false);

  // "Add patient" on the dashboard opens this page with ?new=1: put the cursor in the Name box.
  useEffect(() => {
    if (params.get('new')) {
      setShowAdd(true);
      setTimeout(() => document.getElementById('add-name')?.focus(), 0);
      params.delete('new');
      setParams(params, { replace: true });
    }
  }, [params, setParams]);

  // Load the list. Waits 300 ms after typing, so we do not call the server on every key.
  useEffect(() => {
    let ignore = false;
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const data = await api<{ patients: Patient[] }>(`/patients?search=${encodeURIComponent(search.trim())}`);
        if (!ignore) {
          setPatients(data.patients);
          setListError('');
        }
      } catch (err) {
        if (!ignore) setListError(err instanceof Error ? err.message : 'Could not load patients');
      } finally {
        if (!ignore) setLoading(false);
      }
    }, 300);
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [search, reload]);

  const onAdd = async (e: FormEvent) => {
    e.preventDefault();
    const found = validate(form);
    setErrors(found);
    setFormError('');
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    try {
      await api('/patients', { method: 'POST', body: toBody(form) });
      toast.success(`${form.name.trim()} was added.`);
      setForm(emptyForm);
      setSearch(form.name.trim()); // the new patient is shown right away
      setReload((n) => n + 1);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save the patient';
      // A duplicate phone belongs next to the phone box; everything else goes above the button.
      if (err instanceof ApiError && err.status === 409) setErrors({ phone: msg });
      else setFormError(msg);
    } finally {
      setBusy(false);
    }
  };

  const openEdit = (p: Patient) => {
    setEditing(p);
    setEditForm({ name: p.name, phone: formatPhone(p.phone), age: p.age === null ? '' : String(p.age), gender: p.gender ?? '' });
    setEditErrors({});
    setEditError('');
  };
  const closeEdit = useCallback(() => !editBusy && setEditing(null), [editBusy]);

  const onSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const found = validate(editForm);
    setEditErrors(found);
    setEditError('');
    if (Object.keys(found).length > 0) return;
    setEditBusy(true);
    try {
      await api(`/patients/${editing.id}`, { method: 'PATCH', body: toBody(editForm) });
      toast.success(`${editForm.name.trim()} was updated.`);
      setEditing(null);
      setReload((n) => n + 1);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save the changes';
      if (err instanceof ApiError && err.status === 409) setEditErrors({ phone: msg });
      else setEditError(msg);
    } finally {
      setEditBusy(false);
    }
  };

  // Admin and receptionist (the server refuses the doctor): the whole patient list as a CSV file.
  const exportCsv = async () => {
    setExporting(true);
    try {
      await downloadFile('/patients/export/csv', 'clinicqueue-patients.csv');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not download the file');
    } finally {
      setExporting(false);
    }
  };

  const columns: Column<Patient>[] = [
    { key: 'name', header: 'Patient', render: (p) => <strong>{p.name}</strong> },
    { key: 'phone', header: 'Phone', render: (p) => formatPhone(p.phone) },
    { key: 'age', header: 'Age', render: (p) => p.age ?? '-' },
    { key: 'gender', header: 'Gender', render: (p) => (p.gender ? p.gender[0].toUpperCase() + p.gender.slice(1) : '-') },
    {
      key: 'actions',
      header: 'Actions',
      render: (p) => (
        <div className="row-actions">
          <button type="button" className="small secondary" onClick={() => openEdit(p)}>Edit</button>
          <Link className="btn small secondary" to={`/queue?patientId=${p.id}`}>Create token</Link>
          {canExport && <button type="button" className="small secondary" onClick={() => setApptFor(p)}>Appointments</button>}
        </div>
      ),
    },
  ];

  return (
    <div className="page">
      <PageHeader title="Patients" subtitle="Search first. If the patient is already saved, you do not need to add them again."
        actions={
          <>
            {canExport && (
              <button type="button" className="secondary" onClick={exportCsv} disabled={exporting}>
                {exporting ? 'Preparing...' : 'Export CSV'}
              </button>
            )}
            <button type="button" aria-expanded={showAdd} onClick={() => setShowAdd(!showAdd)}>
              {showAdd ? 'Close form' : 'Add patient'}
            </button>
          </>
        }
      />

      <section className="card" aria-labelledby="add-title" hidden={!showAdd}>
        <h2 id="add-title">Add a new patient</h2>
        <p className="muted form-note"><span className="req">*</span> required</p>
        <form onSubmit={onAdd} noValidate>
          <div className="form-grid">
            <PatientFields form={form} errors={errors} onChange={setForm} idPrefix="add" />
          </div>
          {formError && <div className="error" role="alert">{formError}</div>}
          <div className="row-actions mt">
            <button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Add patient'}</button>
          </div>
        </form>
      </section>

      <section className="card mt" aria-labelledby="find-title">
        <div className="toolbar">
          <h2 id="find-title">Find a patient</h2>
          <div className="grow">
            <SearchInput value={search} onChange={setSearch} placeholder="Search by name or phone number" label="Search patients" />
          </div>
        </div>
        <div className="mt">
          <DataTable
            columns={columns}
            rows={patients}
            rowKey={(p) => p.id}
            loading={loading}
            error={listError}
            onRetry={() => setReload((n) => n + 1)}
            caption="Patients"
            empty={
              search.trim()
                ? { title: 'No patient found', text: 'Check the spelling or number. If this is a new patient, add them above.' }
                : { title: 'No patients yet', text: 'Add your first patient with the form above.' }
            }
          />
          {patients.length >= 50 && <p className="muted mt-sm">Showing the first 50 results. Type a name or number to narrow the list.</p>}
        </div>
      </section>

      <Drawer open={!!apptFor} title={apptFor ? `Appointments: ${apptFor.name}` : 'Appointments'} onClose={() => setApptFor(null)}>
        {apptFor && <PatientAppointments patientId={apptFor.id} today={todayDay()} />}
      </Drawer>

      <Drawer open={!!editing} title="Edit patient" onClose={closeEdit}>
        <form onSubmit={onSaveEdit} noValidate>
          <p className="muted form-note"><span className="req">*</span> required</p>
          <PatientFields form={editForm} errors={editErrors} onChange={setEditForm} idPrefix="edit" />
          {editError && <div className="error" role="alert">{editError}</div>}
          <div className="row-actions mt">
            <button type="submit" disabled={editBusy}>{editBusy ? 'Saving...' : 'Save changes'}</button>
            <button type="button" className="secondary" disabled={editBusy} onClick={closeEdit}>Cancel</button>
          </div>
        </form>
      </Drawer>
    </div>
  );
}
