import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, ApiError, downloadFile } from '../api';
import { useAuth } from '../AuthContext';
import { ageText, formatDate, formatPhone, normalizePhone } from '../format';
import PatientAppointments from '../components/PatientAppointments';
import { emptyForm, Errors, formFromPatient, PatientFields, toBody, validate } from '../components/PatientForm';
import { DuplicateGroup, Patient, PatientListResponse } from '../types';
import { Column, DataTable, Drawer, EmptyState, ErrorBanner, FormField, LoadingSkeleton, PageHeader, Pagination, SearchInput, useToast } from '../ui';
import '../patientProfile.css';

// "Today" in clinic time (Pakistan), the same rule as the server.
const todayDay = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const PAGE_SIZE = 20;

const emptyFilters = { gender: '', ageMin: '', ageMax: '', addedFrom: '', addedTo: '', sort: '' };
type Filters = typeof emptyFilters;

/** Shows the groups of patients that share one phone number. Read only: nothing is merged here. */
function DuplicatesPanel() {
  const [groups, setGroups] = useState<DuplicateGroup[] | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let ignore = false;
    api<{ groups: DuplicateGroup[]; truncated: boolean }>('/patients/duplicates')
      .then((d) => {
        if (ignore) return;
        setGroups(d.groups);
        setTruncated(d.truncated);
      })
      .catch((err) => !ignore && setError(err instanceof Error ? err.message : 'Could not check for duplicates'));
    return () => {
      ignore = true;
    };
  }, []);

  if (error) return <ErrorBanner message={error} />;
  if (!groups) return <LoadingSkeleton lines={4} />;

  return (
    <div>
      <p className="muted">
        These patients share the same phone number. Nothing is changed or merged automatically. Open each profile and check whether
        it is the same person before you decide what to do.
      </p>
      {truncated && <p className="muted">Only the first 20,000 patients were checked.</p>}
      {groups.length === 0 ? (
        <EmptyState title="No duplicate phone numbers found" text="Every patient has a different phone number." />
      ) : (
        <ul className="dup-list">
          {groups.map((g) => (
            <li key={g.phone} className="dup-group">
              <div className="dup-phone">{formatPhone(g.phone)} <span className="muted">· {g.patients.length} patients</span></div>
              <ul>
                {g.patients.map((p) => (
                  <li key={p.id}>
                    <span>
                      <strong>{p.name}</strong>
                      <span className="muted"> · added {formatDate(p.createdAt)}</span>
                    </span>
                    <Link className="btn small secondary" to={`/patients/${p.id}`}>Open profile</Link>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function Patients() {
  const toast = useToast();
  const { user } = useAuth();
  const canExport = user?.role === 'admin' || user?.role === 'receptionist';
  const [params, setParams] = useSearchParams();
  const [exporting, setExporting] = useState(false);

  const [patients, setPatients] = useState<Patient[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [showFilters, setShowFilters] = useState(false);
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');

  // Add form
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState('');
  const [existing, setExisting] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Appointments drawer
  const [apptFor, setApptFor] = useState<Patient | null>(null);

  // Duplicates drawer
  const [showDuplicates, setShowDuplicates] = useState(false);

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

  // The search and filters as a query string. A change goes back to page 1 (see the effect below).
  const queryString = useMemo(() => {
    const q = new URLSearchParams();
    if (search.trim()) q.set('search', search.trim());
    if (filters.gender) q.set('gender', filters.gender);
    if (filters.ageMin !== '') q.set('ageMin', filters.ageMin);
    if (filters.ageMax !== '') q.set('ageMax', filters.ageMax);
    if (filters.addedFrom) q.set('addedFrom', filters.addedFrom);
    if (filters.addedTo) q.set('addedTo', filters.addedTo);
    if (filters.sort) q.set('sort', filters.sort);
    return q.toString();
  }, [search, filters]);

  useEffect(() => {
    setPage(1);
  }, [queryString]);

  const activeFilterCount = Object.values(filters).filter((v) => v !== '').length;
  const filtersInvalid =
    (filters.ageMin !== '' && filters.ageMax !== '' && Number(filters.ageMin) > Number(filters.ageMax)) ||
    (filters.addedFrom !== '' && filters.addedTo !== '' && filters.addedFrom > filters.addedTo);

  // Load the list. Waits 300 ms after typing, so we do not call the server on every key.
  useEffect(() => {
    if (filtersInvalid) return;
    let ignore = false;
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const data = await api<PatientListResponse>(`/patients?${queryString}${queryString ? '&' : ''}page=${page}&pageSize=${PAGE_SIZE}`);
        if (!ignore) {
          setPatients(data.patients);
          setTotal(data.total);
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
  }, [queryString, page, reload, filtersInvalid]);

  /** After a "phone already exists" answer, find that patient so we can offer to open the profile. */
  const findExisting = async (phone: string) => {
    try {
      const wanted = normalizePhone(phone);
      const data = await api<PatientListResponse>(`/patients?search=${encodeURIComponent(phone.trim())}`);
      const hit = data.patients.find((p) => p.phone === wanted);
      return hit ? { id: hit.id, name: hit.name } : null;
    } catch {
      return null;
    }
  };

  const onAdd = async (e: FormEvent) => {
    e.preventDefault();
    const found = validate(form);
    setErrors(found);
    setFormError('');
    setExisting(null);
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    try {
      await api('/patients', { method: 'POST', body: toBody(form, 'add') });
      toast.success(`${form.name.trim()} was added.`);
      setForm(emptyForm);
      setSearch(form.name.trim()); // the new patient is shown right away
      setReload((n) => n + 1);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save the patient';
      // A duplicate phone belongs next to the phone box; everything else goes above the button.
      if (err instanceof ApiError && err.status === 409) {
        setErrors({ phone: msg });
        setExisting(await findExisting(form.phone));
      } else setFormError(msg);
    } finally {
      setBusy(false);
    }
  };

  // The list only has basic details, so load the full record first. Otherwise saving would clear the address and emergency contact.
  const openEdit = async (p: Patient) => {
    try {
      const data = await api<{ patient: Patient }>(`/patients/${p.id}`);
      setEditing(data.patient);
      setEditForm(formFromPatient(data.patient));
      setEditErrors({});
      setEditError('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not open the patient');
    }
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
      await api(`/patients/${editing.id}`, { method: 'PATCH', body: toBody(editForm, 'edit') });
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
    { key: 'name', header: 'Patient', render: (p) => <Link className="pt-name" to={`/patients/${p.id}`}>{p.name}</Link> },
    { key: 'phone', header: 'Phone', render: (p) => formatPhone(p.phone) },
    { key: 'age', header: 'Age', render: (p) => ageText(p) },
    { key: 'gender', header: 'Gender', render: (p) => (p.gender ? p.gender[0].toUpperCase() + p.gender.slice(1) : '-') },
    { key: 'added', header: 'Added', render: (p) => formatDate(p.createdAt) },
    {
      key: 'actions',
      header: 'Actions',
      render: (p) => (
        <div className="row-actions">
          <Link className="btn small" to={`/patients/${p.id}`}>Profile</Link>
          <button type="button" className="small secondary" onClick={() => openEdit(p)}>Edit</button>
          <Link className="btn small secondary" to={`/queue?patientId=${p.id}`}>Create token</Link>
          {canExport && <button type="button" className="small secondary" onClick={() => setApptFor(p)}>Appointments</button>}
        </div>
      ),
    },
  ];

  const hasQuery = search.trim() !== '' || activeFilterCount > 0;

  return (
    <div className="page">
      <PageHeader title="Patients" subtitle="Search first. If the patient is already saved, you do not need to add them again."
        actions={
          <>
            {canExport && (
              <button type="button" className="secondary" onClick={() => setShowDuplicates(true)}>
                Check duplicates
              </button>
            )}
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
          <PatientFields form={form} errors={errors} onChange={setForm} idPrefix="add" />
          {existing && (
            <div className="pp-notice" role="status">
              This phone number already belongs to <strong>{existing.name}</strong>.{' '}
              <Link to={`/patients/${existing.id}`}>Open their profile</Link> instead of adding them again.
            </div>
          )}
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
          <button type="button" className="secondary" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>
            Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
          </button>
        </div>

        {showFilters && (
          <div className="pt-filters mt-sm">
            <div className="form-grid">
              <FormField label="Gender" htmlFor="f-gender">
                <select value={filters.gender} onChange={(e) => setFilters({ ...filters, gender: e.target.value })}>
                  <option value="">Any</option>
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                  <option value="other">Other</option>
                </select>
              </FormField>
              <FormField label="Age from" htmlFor="f-agemin">
                <input type="number" min={0} max={120} value={filters.ageMin} onChange={(e) => setFilters({ ...filters, ageMin: e.target.value })} />
              </FormField>
              <FormField label="Age to" htmlFor="f-agemax">
                <input type="number" min={0} max={120} value={filters.ageMax} onChange={(e) => setFilters({ ...filters, ageMax: e.target.value })} />
              </FormField>
              <FormField label="Added from" htmlFor="f-from">
                <input type="date" value={filters.addedFrom} onChange={(e) => setFilters({ ...filters, addedFrom: e.target.value })} />
              </FormField>
              <FormField label="Added to" htmlFor="f-to">
                <input type="date" value={filters.addedTo} onChange={(e) => setFilters({ ...filters, addedTo: e.target.value })} />
              </FormField>
              <FormField label="Sort by" htmlFor="f-sort">
                <select value={filters.sort} onChange={(e) => setFilters({ ...filters, sort: e.target.value })}>
                  <option value="">Automatic</option>
                  <option value="newest">Newest first</option>
                  <option value="oldest">Oldest first</option>
                  <option value="name">Name A to Z</option>
                </select>
              </FormField>
            </div>
            {filtersInvalid && <div className="error" role="alert">Check the filters: "from" must not be after "to".</div>}
            <div className="row-actions">
              <button type="button" className="small secondary" disabled={activeFilterCount === 0} onClick={() => setFilters(emptyFilters)}>
                Clear filters
              </button>
            </div>
          </div>
        )}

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
              hasQuery
                ? { title: 'No patient found', text: 'Check the spelling, the number or the filters. If this is a new patient, add them above.' }
                : { title: 'No patients yet', text: 'Add your first patient with the form above.' }
            }
          />
          {!listError && total > 0 && <p className="muted mt-sm">{total} {total === 1 ? 'patient' : 'patients'}{hasQuery ? ' found' : ''}</p>}
          <Pagination page={page} pageSize={PAGE_SIZE} total={total} onPageChange={setPage} />
        </div>
      </section>

      <Drawer open={!!apptFor} title={apptFor ? `Appointments: ${apptFor.name}` : 'Appointments'} onClose={() => setApptFor(null)}>
        {apptFor && <PatientAppointments patientId={apptFor.id} today={todayDay()} />}
      </Drawer>

      <Drawer open={showDuplicates} title="Possible duplicate patients" onClose={() => setShowDuplicates(false)}>
        {showDuplicates && <DuplicatesPanel />}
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
