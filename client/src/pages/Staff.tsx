import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../api';
import { Role, useAuth, User } from '../AuthContext';
import { ConfirmDialog, Column, DataTable, ErrorBanner, FormField, Modal, PageHeader, SearchInput, StatCard, useToast } from '../ui';

type RoleFilter = 'all' | Role;
type StatusFilter = 'all' | 'active' | 'inactive';

const ROLE_LABEL: Record<Role, string> = { admin: 'Admin', receptionist: 'Receptionist', doctor: 'Doctor' };

const EMPTY_FORM = { name: '', email: '', password: '', role: 'doctor' as 'doctor' | 'receptionist', speciality: '' };
type FormErrors = Partial<Record<'name' | 'email' | 'password', string>>;

/** Same limits as the server (user.schema.ts), so mistakes are caught before sending. */
function validate(f: typeof EMPTY_FORM): FormErrors {
  const errors: FormErrors = {};
  if (f.name.trim().length < 2) errors.name = 'Enter the full name (at least 2 letters).';
  if (!/^\S+@\S+\.\S+$/.test(f.email.trim())) errors.email = 'Enter a valid email address.';
  if (f.password.length < 8) errors.password = 'Use at least 8 characters.';
  return errors;
}

/** Admin only: see every staff account, add new ones, deactivate or reactivate. */
export default function Staff() {
  const { user: me } = useAuth();
  const toast = useToast();
  const [params, setParams] = useSearchParams();

  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  // Add Staff modal
  const [addOpen, setAddOpen] = useState(params.get('new') === '1');
  const [form, setForm] = useState(EMPTY_FORM);
  const [errors, setErrors] = useState<FormErrors>({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  // Deactivate / Reactivate confirmation
  const [confirm, setConfirm] = useState<{ user: User; makeActive: boolean } | null>(null);
  const [changing, setChanging] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await api<{ users: User[] }>('/users');
      setUsers(data.users);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load staff');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const openAdd = () => {
    setForm(EMPTY_FORM);
    setErrors({});
    setFormError('');
    setShowPassword(false);
    setAddOpen(true);
  };

  const closeAdd = useCallback(() => {
    setAddOpen(false);
    if (params.get('new')) {
      const next = new URLSearchParams(params);
      next.delete('new');
      setParams(next, { replace: true });
    }
  }, [params, setParams]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (statusFilter === 'active' && !u.isActive) return false;
      if (statusFilter === 'inactive' && u.isActive) return false;
      if (!q) return true;
      return [u.name, u.email, u.speciality ?? ''].some((t) => t.toLowerCase().includes(q));
    });
  }, [users, search, roleFilter, statusFilter]);

  const activeOf = (role: Role) => users.filter((u) => u.role === role && u.isActive).length;
  const known = !loading && !error;
  const show = (n: number) => (known ? n : '–');
  const filtering = search.trim() !== '' || roleFilter !== 'all' || statusFilter !== 'all';

  const onAdd = async (e: FormEvent) => {
    e.preventDefault();
    const found = validate(form);
    setErrors(found);
    setFormError('');
    if (Object.keys(found).length > 0) return;

    setSaving(true);
    try {
      await api('/users', {
        method: 'POST',
        body: {
          name: form.name.trim(),
          email: form.email.trim(),
          password: form.password,
          role: form.role,
          speciality: form.role === 'doctor' && form.speciality.trim() ? form.speciality.trim() : undefined,
        },
      });
      toast.success(`${form.name.trim()} was added. They can log in with that email and password.`);
      closeAdd();
      await load();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) setErrors({ email: 'This email is already registered.' });
      else setFormError(err instanceof Error ? err.message : 'Could not add this person');
    } finally {
      setSaving(false);
    }
  };

  const onConfirm = async () => {
    if (!confirm) return;
    setChanging(true);
    try {
      await api(`/users/${confirm.user.id}`, { method: 'PATCH', body: { isActive: confirm.makeActive } });
      toast.success(`${confirm.user.name} was ${confirm.makeActive ? 'reactivated' : 'deactivated'}.`);
      setConfirm(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update this account');
      setConfirm(null);
    } finally {
      setChanging(false);
    }
  };

  const columns: Column<User>[] = [
    {
      key: 'name',
      header: 'Name',
      render: (u) => (
        <>
          <b>{u.name}</b>
          {u.id === me?.id && <span className="muted"> (you)</span>}
          {u.speciality && <div className="muted">{u.speciality}</div>}
        </>
      ),
    },
    { key: 'email', header: 'Email', render: (u) => u.email },
    { key: 'role', header: 'Role', render: (u) => <span className={`badge ${u.role}`}>{ROLE_LABEL[u.role]}</span> },
    {
      key: 'status',
      header: 'Status',
      render: (u) => <span className={`staff-status ${u.isActive ? 'active' : 'inactive'}`}>{u.isActive ? 'Active' : 'Deactivated'}</span>,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (u) =>
        u.id === me?.id ? (
          <span className="muted">-</span>
        ) : u.isActive ? (
          <button type="button" className="small danger" onClick={() => setConfirm({ user: u, makeActive: false })}>Deactivate</button>
        ) : (
          <button type="button" className="small secondary" onClick={() => setConfirm({ user: u, makeActive: true })}>Reactivate</button>
        ),
    },
  ];

  return (
    <div className="page">
      <PageHeader
        title="Staff & Access"
        subtitle="Who can log in to this clinic, and what they can do."
        actions={<button type="button" onClick={openAdd}>Add staff</button>}
      />

      <div className="stat-grid">
        <StatCard label="Active doctors" value={show(activeOf('doctor'))} />
        <StatCard label="Active receptionists" value={show(activeOf('receptionist'))} />
        <StatCard
          label="Deactivated"
          value={show(users.filter((u) => !u.isActive).length)}
          hint="Cannot log in"
        />
      </div>

      <div className="card">
        <div className="toolbar">
          <div className="grow">
            <SearchInput value={search} onChange={setSearch} placeholder="Search name, email or specialty" label="Search staff" />
          </div>
          <div className="filters">
            <div>
              <label htmlFor="staff-role">Role</label>
              <select id="staff-role" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value as RoleFilter)}>
                <option value="all">All roles</option>
                <option value="doctor">Doctors</option>
                <option value="receptionist">Receptionists</option>
                <option value="admin">Admins</option>
              </select>
            </div>
            <div>
              <label htmlFor="staff-status">Status</label>
              <select id="staff-status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}>
                <option value="all">All</option>
                <option value="active">Active</option>
                <option value="inactive">Deactivated</option>
              </select>
            </div>
          </div>
        </div>

        <div className="mt">
          <DataTable
            columns={columns}
            rows={shown}
            rowKey={(u) => u.id}
            loading={loading}
            error={error}
            onRetry={load}
            caption="Staff accounts"
            empty={
              filtering
                ? {
                    title: 'No staff match these filters',
                    action: (
                      <button
                        type="button"
                        className="small secondary"
                        onClick={() => {
                          setSearch('');
                          setRoleFilter('all');
                          setStatusFilter('all');
                        }}
                      >
                        Clear filters
                      </button>
                    ),
                  }
                : { title: 'No staff yet', text: 'Add a doctor or receptionist so they can log in.' }
            }
          />
        </div>
      </div>

      <Modal open={addOpen} title="Add staff" onClose={closeAdd} busy={saving}>
        <form onSubmit={onAdd} noValidate>
          <div className="form-stack">
            <FormField label="Full name" required error={errors.name}>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="off" />
            </FormField>
            <FormField label="Role" required>
              <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as 'doctor' | 'receptionist' })}>
                <option value="doctor">Doctor</option>
                <option value="receptionist">Receptionist</option>
              </select>
            </FormField>
            {form.role === 'doctor' && (
              <FormField label="Specialty" optional hint="For example: General physician, Pediatrician">
                <input value={form.speciality} onChange={(e) => setForm({ ...form, speciality: e.target.value })} maxLength={100} />
              </FormField>
            )}
            <FormField label="Email" required error={errors.email}>
              <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="off" />
            </FormField>
            <FormField label="Temporary password" required error={errors.password} hint="At least 8 characters. Share it with them privately.">
              <input
                type={showPassword ? 'text' : 'password'}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                autoComplete="new-password"
              />
            </FormField>
            <label className="check-row">
              <input type="checkbox" checked={showPassword} onChange={(e) => setShowPassword(e.target.checked)} />
              Show password
            </label>
          </div>
          {formError && <ErrorBanner message={formError} />}
          <div className="dialog-actions mt">
            <button type="button" className="secondary" onClick={closeAdd} disabled={saving}>Cancel</button>
            <button type="submit" disabled={saving}>{saving ? 'Adding...' : 'Add staff'}</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={confirm !== null}
        title={confirm?.makeActive ? 'Reactivate this account?' : 'Deactivate this account?'}
        message={
          confirm?.makeActive ? (
            <>
              <b>{confirm.user.name}</b> will be able to log in again as {ROLE_LABEL[confirm.user.role].toLowerCase()}.
            </>
          ) : (
            <>
              <b>{confirm?.user.name}</b> will not be able to log in. Their past visits and notes are kept, and you can
              reactivate the account later.
            </>
          )
        }
        confirmLabel={confirm?.makeActive ? 'Reactivate' : 'Deactivate'}
        cancelLabel="Cancel"
        danger={!confirm?.makeActive}
        busy={changing}
        onConfirm={onConfirm}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
