import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { clinicWhatsAppUrl } from '../whatsapp';
import { formatDay } from '../format';
import { ConsultationRecord } from '../types';
import { ErrorBanner, useToast } from '../ui';

const empty: ConsultationRecord = {
  symptoms: [], clinicalHistory: '', diagnosis: [], examinationNotes: '', treatmentPlan: '',
  followUpDate: null, followUpInstructions: '',
  vitals: { bloodPressure: '', temperature: '', pulse: '', oxygenSaturation: '', height: '', weight: '' },
};
const splitList = (value: string) => value.split(',').map((x) => x.trim()).filter(Boolean);
const joinList = (value: string[]) => value.join(', ');

export default function ConsultationPanel({ visitId, initial, disabled = false, onDirtyChange }: {
  visitId: string; initial?: ConsultationRecord | null; disabled?: boolean; onDirtyChange?: (dirty: boolean) => void;
}) {
  const toast = useToast();
  const { clinic } = useAuth();
  const [printInfo, setPrintInfo] = useState<{ clinic: {name:string;phone:string;address:string}; patient:{name:string;phone:string;age:number|null;gender:string|null}; doctor:{name:string;speciality:string|null}; date:string; tokenNumber:number } | null>(null);
  const [printing, setPrinting] = useState(false);
  const [form, setForm] = useState<ConsultationRecord>(initial ?? empty);
  const [saved, setSaved] = useState(JSON.stringify(initial ?? empty));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let ignore = false;
    api<{clinic:{name:string;phone:string;address:string};patient:{name:string;phone:string;age:number|null;gender:string|null};doctor:{name:string;speciality:string|null};date:string;tokenNumber:number}>(`/prescriptions/visit/${visitId}`)
      .then(d => { if (!ignore) setPrintInfo(d); }).catch(() => undefined);
    return () => { ignore = true; };
  }, [visitId]);
  useEffect(() => {
    const value = initial ?? empty;
    setForm(value);
    setSaved(JSON.stringify(value));
  }, [visitId]);
  const dirty = JSON.stringify(form) !== saved;
  const dirtyCallback = useRef(onDirtyChange);
  dirtyCallback.current = onDirtyChange;
  useEffect(() => { dirtyCallback.current?.(dirty); }, [dirty]);
  useEffect(() => () => dirtyCallback.current?.(false), []);
  const patch = <K extends keyof ConsultationRecord>(key: K, value: ConsultationRecord[K]) => setForm((f) => ({ ...f, [key]: value }));
  const setVital = (key: keyof ConsultationRecord['vitals'], value: string) =>
    setForm((f) => ({ ...f, vitals: { ...f.vitals, [key]: value } }));
  async function save() {
    setBusy(true); setError('');
    try {
      const payload = { ...form, symptoms: form.symptoms, diagnosis: form.diagnosis };
      await api(`/visits/${visitId}/consultation`, { method: 'PATCH', body: payload });
      setSaved(JSON.stringify(form));
      toast.success('Clinical consultation saved.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save consultation');
    } finally { setBusy(false); }
  }
  return <section className="consultation-panel">
    <div className="consultation-heading"><div><h3>Clinical consultation</h3><p className="muted">Record the clinician's findings and decisions. No automatic diagnosis or medication advice is generated.</p></div>
      <button type="button" className="small secondary" disabled={!printInfo} onClick={() => setPrinting(true)}>Print consultation summary</button>
    </div>
    {error && <ErrorBanner message={error} />}
    <h4>Vitals</h4>
    <div className="clinical-grid">
      {([
        ['bloodPressure','Blood pressure','e.g. 120/80 mmHg'],['temperature','Temperature','e.g. 37 °C'],
        ['pulse','Pulse','e.g. 78 bpm'],['oxygenSaturation','Oxygen saturation','e.g. 98%'],
        ['height','Height','e.g. 170 cm'],['weight','Weight','e.g. 68 kg'],
      ] as const).map(([key,label,placeholder]) => <label key={key}>{label}<input value={form.vitals[key]} placeholder={placeholder} disabled={disabled}
        onChange={(e) => setVital(key,e.target.value)} /></label>)}
    </div>
    <div className="clinical-grid clinical-grid-two">
      <label>Symptoms <span className="opt">Separate multiple with commas</span><input value={joinList(form.symptoms)} disabled={disabled} placeholder="Fever, headache"
        onChange={(e) => patch('symptoms',splitList(e.target.value))} /></label>
      <label>Diagnosis <span className="opt">Doctor-entered; separate with commas</span><input value={joinList(form.diagnosis)} disabled={disabled} placeholder="Enter clinical diagnosis"
        onChange={(e) => patch('diagnosis',splitList(e.target.value))} /></label>
      <label>Clinical history<textarea value={form.clinicalHistory} maxLength={3000} disabled={disabled} onChange={(e) => patch('clinicalHistory',e.target.value)} /></label>
      <label>Examination notes<textarea value={form.examinationNotes} maxLength={3000} disabled={disabled} onChange={(e) => patch('examinationNotes',e.target.value)} /></label>
      <label>Treatment plan<textarea value={form.treatmentPlan} maxLength={3000} disabled={disabled} onChange={(e) => patch('treatmentPlan',e.target.value)} /></label>
      <label>Follow-up instructions<textarea value={form.followUpInstructions} maxLength={1000} disabled={disabled} onChange={(e) => patch('followUpInstructions',e.target.value)} /></label>
      <label>Follow-up date<input type="date" value={form.followUpDate ?? ''} disabled={disabled} onChange={(e) => patch('followUpDate',e.target.value || null)} /></label>
    </div>
    <div className="notes-row"><button type="button" className="small" disabled={disabled || busy || !dirty} onClick={save}>Save clinical record</button>{dirty && <span className="muted">Unsaved clinical changes</span>}</div>
    {form.followUpDate && printInfo?.patient.phone && clinic?.settings?.notifications?.whatsappFollowUps !== false && (() => { const url = clinicWhatsAppUrl(printInfo.patient.phone, clinic?.settings?.notifications?.whatsappTemplates?.followUp, 'Hello {patientName}, this is a follow-up reminder from {clinicName}. Your follow-up date is {followUpDate}. Please contact the clinic if you need to change the appointment.', { patientName: printInfo.patient.name, clinicName: clinic?.name ?? 'the clinic', followUpDate: formatDay(form.followUpDate), date: formatDay(form.followUpDate), time: '', doctorName: '', tokenNumber: String(printInfo.tokenNumber), trackingLink: '' }); return url ? <p><a className="whatsapp" href={url} target="_blank" rel="noopener noreferrer">Prepare follow-up WhatsApp reminder</a></p> : null; })()}
    {printing && printInfo && <div className="receipt rx consultation-print">
      <h2>{printInfo.clinic.name}</h2><p className="receipt-sub">{[printInfo.clinic.address,printInfo.clinic.phone].filter(Boolean).join(' | ')}</p>
      <p className="receipt-title">Consultation Summary</p>
      <dl><div><dt>Patient</dt><dd>{printInfo.patient.name}</dd></div><div><dt>Date</dt><dd>{formatDay(printInfo.date)}</dd></div><div><dt>Token</dt><dd>#{printInfo.tokenNumber}</dd></div><div><dt>Doctor</dt><dd>{printInfo.doctor.name} {printInfo.doctor.speciality ?? ''}</dd></div></dl>
      <h4>Vitals</h4><p>{Object.entries(form.vitals).filter(([,v])=>v).map(([k,v])=>`${k}: ${v}`).join(' · ') || 'Not recorded'}</p>
      <h4>Symptoms</h4><p>{joinList(form.symptoms) || 'Not recorded'}</p><h4>Clinical history</h4><p>{form.clinicalHistory || 'Not recorded'}</p>
      <h4>Diagnosis</h4><p>{joinList(form.diagnosis) || 'Not recorded'}</p><h4>Examination</h4><p>{form.examinationNotes || 'Not recorded'}</p>
      <h4>Treatment plan</h4><p>{form.treatmentPlan || 'Not recorded'}</p><h4>Follow-up</h4><p>{[form.followUpDate,form.followUpInstructions].filter(Boolean).join(' · ') || 'Not recorded'}</p>
      <div className="receipt-buttons"><button type="button" onClick={()=>window.print()}>Print / Save as PDF</button><button type="button" onClick={()=>setPrinting(false)}>Close</button></div>
    </div>}
  </section>;
}
