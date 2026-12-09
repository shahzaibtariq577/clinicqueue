import { ReactNode } from 'react';
import { formatPhone } from '../format';

interface Props {
  name: string;
  phone?: string;
  age?: number | null;
  gender?: string | null;
  tokenNumber?: number;
  /** Shown on the right (a status badge, a button...). */
  aside?: ReactNode;
}

/** Compact "who is this patient" block, used on the queue, doctor and history pages. */
export default function PatientSummaryCard({ name, phone, age, gender, tokenNumber, aside }: Props) {
  const details = [age != null ? `${age} yrs` : '', gender ?? '', phone ? formatPhone(phone) : ''].filter(Boolean).join(' · ');
  return (
    <div className="patient-summary">
      {tokenNumber != null && <div className="ps-token" aria-label={`Token ${tokenNumber}`}>#{tokenNumber}</div>}
      <div className="ps-main">
        <div className="ps-name">{name}</div>
        {details && <div className="muted">{details}</div>}
      </div>
      {aside && <div className="ps-aside">{aside}</div>}
    </div>
  );
}
