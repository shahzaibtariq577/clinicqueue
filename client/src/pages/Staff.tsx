import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../api';
import { Role, useAuth, User } from '../AuthContext';
import { rupees } from '../format';
import DoctorSchedule from '../components/DoctorSchedule';
import { ConfirmDialog, Column, DataTable, ErrorBanner, FormField, Modal, PageHeader, SearchInput, StatCard, useToast } from '../ui';

type RoleFilter = 'all' | Role;
type StatusFilter = 'all' | 'active' | 'inactive';

const ROLE_LABEL: Record<Role, string> = { admin: 'Admin', receptionist: 'Receptionist', doctor: 'Doctor' };

const EMPTY_FORM = { name: '', email: '', password: '', role: 'doctor' as 'doctor' | 'receptionist', speciality: '', fee: '' };
type FormErrors = Partial<Record<'name' | 'email' | 'password' | 'fee', string>>;

/** A fee is a whole number of rupees from 1 to 1,000,000 (same limits as the server). */
const feeProblem = (text: string): string => {
  const n = Number(text);
  return text.trim() !== '' && Number.isInteger(n) && n >= 1 && n <= 1_000_000
    ? ''
    : 'Enter the consultation fee in whole rupees, more than 0 (for example 1500).';
};

/** Same limits as the server (user.schema.ts), so mistakes are caught before sending. */
function validate(f: typeof EMPTY_FORM): FormErrors {
  const errors: FormErrors = {};
  if (f.name.trim().length < 2) errors.name = 'Enter the full name (at least 2 letters).';
  if (!/^\S+@\S+\.\S+$/.test(f.email.trim())) errors.email = 'Enter a valid email address.';
  if (f.password.length < 8) errors.password = 'Use at least 8 characters.';
  if (f.role === 'doctor' && feeProblem(f.fee)) errors.fee = feeProblem(f.fee);
  return errors;
}

/** Admin only: see every staff account, add new ones, deactivate or reactivate. */
export default function Staff() {
  const { user: me, clinic } = useAuth();
  const defaultFee = clinic?.settings?.doctorFee ?? 0;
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

  // Edit doctor modal + the "are you sure?" step when the fee changes
  const [editing, setEditing] = useState<User | null>(null);
  const [editForm, setEditForm] = useState({ name: '', speciality: '', fee: '' });
  const [editErrors, setEditErrors] = useState<Partial<Record<'name' | 'fee', string>>>({});
  const [editError, setEditError] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [feeConfirm, setFeeConfirm] = useState<{ doctor: User; newFee: number } | null>(null);
  const [resetTarget, setResetTarget] = useState<User | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [resetSaving, setResetSaving] = useState(false);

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
          fee: form.role === 'doctor' ? Number(form.fee) : undefined,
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

  const openEdit = (u: User) => {
    setEditing(u);
    setEditForm({ name: u.name, speciality: u.speciality ?? '', fee: u.fee ? String(u.fee) : '' });
    setEditErrors({});
    setEditError('');
  };

  /** Sends the changes. `withFee` is false when the fee did not change. */
  const saveEdit = async (doctor: User, withFee: boolean) => {
    setEditSaving(true);
    setEditError('');
    try {
      await api(`/users/${doctor.id}`, {
        method: 'PATCH',
        body: {
          name: editForm.name.trim(),
          speciality: editForm.speciality.trim(),
          ...(withFee ? { fee: Number(editForm.fee) } : {}),
        },
      });
      toast.success(withFee ? `${doctor.name}'s fee was updated. Old receipts keep their old fee.` : `${doctor.name} was updated.`);
      setFeeConfirm(null);
      setEditing(null);
      await load();
    } catch (err) {
      setFeeConfirm(null);
      setEditError(err instanceof Error ? err.message : 'Could not save the changes');
    } finally {
      setEditSaving(false);
    }
  };

  const onEditSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const found: typeof editErrors = {};
    if (editForm.name.trim().length < 2) found.name = 'Enter the full name (at least 2 letters).';
    // A doctor who still uses the clinic default fee may stay that way (fee left empty).
    const keepsDefault = editForm.fee.trim() === '' && !editing.fee;
    if (!keepsDefault && feeProblem(editForm.fee)) found.fee = feeProblem(editForm.fee);
    setEditErrors(found);
    if (Object.keys(found).length > 0) return;

    const newFee = Number(editForm.fee);
    if (!keepsDefault && newFee !== editing.fee) setFeeConfirm({ doctor: editing, newFee }); // ask first
    else void saveEdit(editing, false);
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
    { key: 'lastLogin', header: 'Last login', render: (u) => u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : <span className="muted">Never</span> },
    {
      key: 'fee',
      header: 'Consultation fee',
      render: (u) =>
        u.role !== 'doctor' ? (
          <span className="muted">-</span>
        ) : u.fee ? (
          <b>{rupees(u.fee)}</b>
        ) : (
          <span className="muted">Clinic default ({rupees(defaultFee)})</span>
        ),
    },
    { key: 'role', header: 'Role', render: (u) => <span className={`badge ${u.role}`}>{ROLE_LABEL[u.role]}</span> },
    {
      key: 'status',
      header: 'Status',
      render: (u) => <span className={`staff-status ${u.isActive ? 'active' : 'inactive'}`}>{u.isActive ? 'Active' : 'Deactivated'}</span>,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (u) => (
        <div className="row-actions">
          {u.role === 'doctor' && <button type="button" className="small secondary" onClick={() => openEdit(u)}>Edit</button>}
          <button type="button" className="small secondary" onClick={() => { setResetTarget(u); setResetPassword(''); }}>Reset password</button>
          {u.id === me?.id ? (
            <span className="muted">-</span>
          ) : u.isActive ? (
            <button type="button" className="small danger" onClick={() => setConfirm({ user: u, makeActive: false })}>Deactivate</button>
          ) : (
            <button type="button" className="small secondary" onClick={() => setConfirm({ user: u, makeActive: true })}>Reactivate</button>
          )}
        </div>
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

      <DoctorSchedule doctors={users.filter((u) => u.role === 'doctor' && u.isActive).map((u) => ({ id: u.id, name: u.name }))} onSaved={load} />

      <Modal open={Boolean(resetTarget)} title={`Reset password${resetTarget ? ` — ${resetTarget.name}` : ''}`} onClose={() => setResetTarget(null)} busy={resetSaving}>
        <form onSubmit={async (e) => { e.preventDefault(); if (!resetTarget || resetPassword.length < 8) return; setResetSaving(true); try { await api(`/users/${resetTarget.id}`, { method: 'PATCH', body: { password: resetPassword } }); toast.success('Password reset. All existing sessions for this account have been signed out.'); setResetTarget(null); setResetPassword(''); await load(); } catch (err) { toast.error(err instanceof Error ? err.message : 'Could not reset password'); } finally { setResetSaving(false); } }}>
          <FormField label="Temporary password" required hint="At least 8 characters. Share it with the staff member privately.">
            <input type="password" autoComplete="new-password" minLength={8} value={resetPassword} onChange={(e) => setResetPassword(e.target.value)} />
          </FormField>
          <p className="muted">Resetting the password immediately invalidates all sessions for this account.</p>
          <div className="dialog-actions mt"><button type="button" className="secondary" onClick={() => setResetTarget(null)} disabled={resetSaving}>Cancel</button><button type="submit" disabled={resetSaving || resetPassword.length < 8}>{resetSaving ? 'Resetting…' : 'Reset password'}</button></div>
        </form>
      </Modal>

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
            {form.role === 'doctor' && (
              <FormField label="Consultation fee (Rs)" required error={errors.fee} hint="Whole rupees. Only the admin can change it later.">
                <input value={form.fee} inputMode="numeric" onChange={(e) => setForm({ ...form, fee: e.target.value })} />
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

      <Modal open={editing !== null} title="Edit doctor" onClose={() => setEditing(null)} busy={editSaving}>
        <form onSubmit={onEditSubmit} noValidate>
          <div className="form-stack">
            <FormField label="Full name" required error={editErrors.name}>
              <input value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} autoComplete="off" />
            </FormField>
            <FormField label="Specialty" optional>
              <input value={editForm.speciality} onChange={(e) => setEditForm({ ...editForm, speciality: e.target.value })} maxLength={100} />
            </FormField>
            <FormField
              label="Consultation fee (Rs)"
              required={Boolean(editing?.fee)}
              error={editErrors.fee}
              hint="Only new visits use a changed fee. Old visits and receipts keep the fee they were paid with."
            >
              <input value={editForm.fee} inputMode="numeric" onChange={(e) => setEditForm({ ...editForm, fee: e.target.value })} />
            </FormField>
          </div>
          {editError && <ErrorBanner message={editError} />}
          <div className="dialog-actions mt">
            <button type="button" className="secondary" onClick={() => setEditing(null)} disabled={editSaving}>Cancel</button>
            <button type="submit" disabled={editSaving}>{editSaving ? 'Saving...' : 'Save changes'}</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={feeConfirm !== null}
        title="Change the consultation fee?"
        message={
          feeConfirm && (
            <>
              <b>{feeConfirm.doctor.name}</b>'s fee will change from{' '}
              <b>{feeConfirm.doctor.fee ? rupees(feeConfirm.doctor.fee) : `the clinic default (${rupees(defaultFee)})`}</b> to{' '}
              <b>{rupees(feeConfirm.newFee)}</b>. New visits will use the new fee. Payments already made, and their receipts,
              keep the old fee.
            </>
          )
        }
        confirmLabel="Yes, change the fee"
        cancelLabel="Go back"
        busy={editSaving}
        onConfirm={() => feeConfirm && saveEdit(feeConfirm.doctor, true)}
        onCancel={() => setFeeConfirm(null)}
      />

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
