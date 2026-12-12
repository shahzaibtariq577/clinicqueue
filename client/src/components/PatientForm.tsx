import { ageFromDob, formatPhone, isValidPkMobile, normalizePhone, todayInClinic } from '../format';
import { Patient } from '../types';
import { FormField } from '../ui';

// The form used to add a patient and to edit one (on the Patients page and on the patient profile).

export const emptyForm = {
  name: '',
  phone: '',
  dateOfBirth: '',
  age: '',
  gender: '',
  address: '',
  ecName: '',
  ecPhone: '',
  ecRelation: '',
};
export type FormState = typeof emptyForm;
export type Errors = Partial<Record<keyof FormState, string>>;

/** Fills the form from a saved patient (for editing). */
export function formFromPatient(p: Patient): FormState {
  return {
    name: p.name,
    phone: formatPhone(p.phone),
    dateOfBirth: p.dateOfBirth ?? '',
    age: p.age === null ? '' : String(p.age),
    gender: p.gender ?? '',
    address: p.address ?? '',
    ecName: p.emergencyContact?.name ?? '',
    ecPhone: p.emergencyContact ? formatPhone(p.emergencyContact.phone) : '',
    ecRelation: p.emergencyContact?.relation ?? '',
  };
}

/** Checks the form in the browser first, with the same rules as the server. */
export function validate(f: FormState): Errors {
  const e: Errors = {};
  if (f.name.trim().length < 2) e.name = 'Enter the patient name (at least 2 letters).';
  if (!f.phone.trim()) e.phone = 'Phone number is required.';
  else if (!isValidPkMobile(f.phone)) e.phone = 'Enter a valid mobile number, like 0321 1234567.';

  if (f.dateOfBirth) {
    if (f.dateOfBirth > todayInClinic()) e.dateOfBirth = 'Date of birth cannot be in the future.';
    else if (ageFromDob(f.dateOfBirth) > 120) e.dateOfBirth = 'Date of birth is too far in the past.';
  } else if (f.age !== '') {
    const n = Number(f.age);
    if (!Number.isInteger(n) || n < 0 || n > 120) e.age = 'Age must be a whole number from 0 to 120.';
  }

  if (f.address.trim().length > 300) e.address = 'Address is too long (300 letters at most).';

  // An emergency contact needs a name AND a phone. Leave all three empty to have none.
  const anyContact = f.ecName.trim() || f.ecPhone.trim() || f.ecRelation.trim();
  if (anyContact) {
    if (f.ecName.trim().length < 2) e.ecName = 'Enter the contact name (at least 2 letters).';
    const digits = normalizePhone(f.ecPhone);
    if (!f.ecPhone.trim()) e.ecPhone = 'Enter the contact phone number.';
    else if (!/^\d{10,15}$/.test(digits)) e.ecPhone = 'Enter a valid phone number.';
  }
  return e;
}

/**
 * The body sent to the server.
 *  - "add": empty optional fields are simply left out.
 *  - "edit": an emptied optional field is sent as null, which tells the server to clear it.
 */
export function toBody(f: FormState, mode: 'add' | 'edit') {
  const contact = f.ecName.trim() && f.ecPhone.trim()
    ? { name: f.ecName.trim(), phone: f.ecPhone.trim(), ...(f.ecRelation.trim() ? { relation: f.ecRelation.trim() } : {}) }
    : null;
  const body: Record<string, unknown> = { name: f.name.trim(), phone: f.phone.trim() };

  if (f.dateOfBirth) body.dateOfBirth = f.dateOfBirth; // the server works the age out from this
  else if (mode === 'edit') body.dateOfBirth = null;
  if (!f.dateOfBirth && f.age !== '') body.age = Number(f.age);
  if (f.gender) body.gender = f.gender;

  if (f.address.trim()) body.address = f.address.trim();
  else if (mode === 'edit') body.address = null;

  if (contact) body.emergencyContact = contact;
  else if (mode === 'edit') body.emergencyContact = null;
  return body;
}

interface FieldsProps {
  form: FormState;
  errors: Errors;
  onChange: (f: FormState) => void;
  idPrefix: string;
}

/** All patient inputs. Used in the "Add patient" panel, the edit drawer and the profile page. */
export function PatientFields({ form, errors, onChange, idPrefix }: FieldsProps) {
  const set = (key: keyof FormState) => (e: { target: { value: string } }) => onChange({ ...form, [key]: e.target.value });
  const hasDob = form.dateOfBirth !== '';
  const computedAge = hasDob && form.dateOfBirth <= todayInClinic() ? String(ageFromDob(form.dateOfBirth)) : '';

  return (
    <>
      <div className="form-grid">
        <FormField label="Name" htmlFor={`${idPrefix}-name`} required error={errors.name}>
          <input value={form.name} onChange={set('name')} autoComplete="off" />
        </FormField>
        <FormField label="Phone" htmlFor={`${idPrefix}-phone`} required hint="Pakistan mobile, like 0321 1234567" error={errors.phone}>
          <input value={form.phone} onChange={set('phone')} inputMode="tel" autoComplete="off" />
        </FormField>
        <FormField label="Date of birth" htmlFor={`${idPrefix}-dob`} optional error={errors.dateOfBirth} hint="The age is then worked out for you.">
          <input type="date" max={todayInClinic()} value={form.dateOfBirth} onChange={set('dateOfBirth')} />
        </FormField>
        <FormField
          label="Age"
          htmlFor={`${idPrefix}-age`}
          optional
          error={errors.age}
          hint={hasDob ? 'Worked out from the date of birth.' : 'Only if you do not know the date of birth.'}
        >
          <input
            type="number"
            min={0}
            max={120}
            value={hasDob ? computedAge : form.age}
            disabled={hasDob}
            onChange={set('age')}
          />
        </FormField>
        <FormField label="Gender" htmlFor={`${idPrefix}-gender`} optional>
          <select value={form.gender} onChange={set('gender')}>
            <option value="">Not set</option>
            <option value="male">Male</option>
            <option value="female">Female</option>
            <option value="other">Other</option>
          </select>
        </FormField>
      </div>

      <FormField label="Address" htmlFor={`${idPrefix}-address`} optional error={errors.address}>
        <textarea rows={2} maxLength={300} value={form.address} onChange={set('address')} autoComplete="off" />
      </FormField>

      <h3 className="pf-subhead">Emergency contact <span className="opt">(optional)</span></h3>
      <div className="form-grid">
        <FormField label="Contact name" htmlFor={`${idPrefix}-ecname`} error={errors.ecName}>
          <input value={form.ecName} onChange={set('ecName')} autoComplete="off" />
        </FormField>
        <FormField label="Contact phone" htmlFor={`${idPrefix}-ecphone`} error={errors.ecPhone}>
          <input value={form.ecPhone} onChange={set('ecPhone')} inputMode="tel" autoComplete="off" />
        </FormField>
        <FormField label="Relation" htmlFor={`${idPrefix}-ecrel`} hint="For example Father, Wife">
          <input value={form.ecRelation} onChange={set('ecRelation')} maxLength={50} autoComplete="off" />
        </FormField>
      </div>
    </>
  );
}
