import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { formatDay } from '../format';
import { ErrorBanner, useToast } from '../ui';
import '../billing.css';
import '../prescription.css';

export interface PrescriptionItem {
  name: string; dose: string; frequency: string; days: number | null; instructions: string;
  dosageForm?: string; route?: string; quantity?: string;
}
interface MedicineOption { id: string; name: string; dosageForm: string; route: string }
interface Version { savedAt: string; items: PrescriptionItem[]; advice: string }
export interface PrescriptionData {
  visitId: string; date: string; tokenNumber: number;
  clinic: { name: string; phone: string; address: string; logoUrl?: string; prescriptionFooter?: string };
  patient: { name: string; age: number | null; gender: string | null };
  doctor: { name: string; speciality: string | null };
  prescription: { items: PrescriptionItem[]; advice: string; updatedAt: string; versions?: Version[] } | null;
}
interface Row {
  name: string; dose: string; dosageForm: string; route: string; frequency: string;
  days: string; quantity: string; instructions: string;
}
const emptyRow = (): Row => ({ name: '', dose: '', dosageForm: '', route: '', frequency: '', days: '', quantity: '', instructions: '' });
const toRows = (items: PrescriptionItem[] | undefined): Row[] => items?.length
  ? items.map((i) => ({ name:i.name, dose:i.dose, dosageForm:i.dosageForm ?? '', route:i.route ?? '', frequency:i.frequency,
      days:i.days == null ? '' : String(i.days), quantity:i.quantity ?? '', instructions:i.instructions }))
  : [emptyRow()];
const message = (e: unknown) => e instanceof Error ? e.message : 'Something went wrong';

export default function PrescriptionPanel({ visitId, onDirtyChange }: { visitId: string; onDirtyChange?: (dirty: boolean) => void }) {
  const toast = useToast();
  const [data,setData] = useState<PrescriptionData | null>(null);
  const [rows,setRows] = useState<Row[]>([emptyRow()]);
  const [advice,setAdvice] = useState('');
  const [saved,setSaved] = useState('');
  const [catalogue,setCatalogue] = useState<MedicineOption[]>([]);
  const [error,setError] = useState('');
  const [loadError,setLoadError] = useState('');
  const [busy,setBusy] = useState(false);
  const [printing,setPrinting] = useState(false);
  const [showVersions,setShowVersions] = useState(false);
  const snapshot = (r: Row[],a: string) => JSON.stringify([r,a]);
  const dirty = data !== null && snapshot(rows,advice) !== saved;
  const apply = (d: PrescriptionData) => {
    const r=toRows(d.prescription?.items); const a=d.prescription?.advice ?? '';
    setData(d); setRows(r); setAdvice(a); setSaved(snapshot(r,a));
  };
  useEffect(() => {
    let ignore=false;
    Promise.all([
      api<PrescriptionData>(`/prescriptions/visit/${visitId}`),
      api<{medicines:MedicineOption[]}>('/prescriptions/catalogue'),
    ]).then(([d,c]) => { if (!ignore) { apply(d); setCatalogue(c.medicines); } })
      .catch((e) => { if (!ignore) setLoadError(message(e)); });
    return () => { ignore=true; };
  },[visitId]);
  const onDirty=useRef(onDirtyChange); onDirty.current=onDirtyChange;
  useEffect(() => { onDirty.current?.(dirty); },[dirty]);
  useEffect(() => () => onDirty.current?.(false),[]);
  const change = (i:number, patch:Partial<Row>) => setRows(r=>r.map((row,n)=>n===i?{...row,...patch}:row));
  const remove = (i:number) => setRows(r=>r.length===1?[emptyRow()]:r.filter((_,n)=>n!==i));
  async function saveMedicineToCatalogue(i:number) {
    const row=rows[i]; if (!row.name.trim()) return setError('Enter a medicine name first.');
    try {
      const result=await api<{medicine:MedicineOption}>('/prescriptions/catalogue',{method:'POST',body:{name:row.name.trim(),dosageForm:row.dosageForm,route:row.route}});
      setCatalogue(c=>[...c.filter(m=>m.id!==result.medicine.id),result.medicine].sort((a,b)=>a.name.localeCompare(b.name)));
      toast.success('Medicine added to clinic catalogue.');
    } catch(e) { setError(message(e)); }
  }
  async function save() {
    setError('');
    const filled=rows.filter(r=>Object.values(r).some(v=>String(v).trim()));
    if (!filled.length) return setError('Add at least one medicine.');
    if (filled.some(r=>!r.name.trim())) return setError('Every medicine needs a name.');
    if (filled.some(r=>r.days.trim()!==''&&(!Number.isInteger(Number(r.days))||Number(r.days)<1||Number(r.days)>365))) return setError('Duration must be a whole number from 1 to 365 days.');
    setBusy(true);
    try {
      const d=await api<PrescriptionData>(`/prescriptions/visit/${visitId}`,{method:'PUT',body:{
        items:filled.map(r=>({name:r.name.trim(),dose:r.dose.trim(),dosageForm:r.dosageForm.trim(),route:r.route.trim(),
          frequency:r.frequency.trim(),days:r.days.trim()===''?null:Number(r.days),quantity:r.quantity.trim(),instructions:r.instructions.trim()})),
        advice:advice.trim(),
      }});
      apply(d); toast.success('Prescription saved. Previous version retained.');
    } catch(e) { setError(message(e)); } finally { setBusy(false); }
  }
  if (loadError) return <ErrorBanner message={loadError}/>;
  if (!data) return <p className="muted">Loading prescription...</p>;
  const rx=data.prescription; const age=data.patient.age===null?'':`${data.patient.age} yrs`;
  const gender=data.patient.gender?data.patient.gender[0].toUpperCase()+data.patient.gender.slice(1):'';
  return <div className="rx-panel">
    <h3>Prescription</h3>
    <p className="muted">Medicine selection and dosage details must be entered and confirmed by the doctor.</p>
    {error && <ErrorBanner message={error}/>}
    {rows.map((row,i)=><div className="rx-editor" key={i}>
      <div className="rx-fields">
        <label>Medicine<input list="clinic-medicine-catalogue" placeholder="Medicine name" maxLength={100} value={row.name} onChange={e=>{
          const name=e.target.value; const match=catalogue.find(m=>m.name.toLowerCase()===name.trim().toLowerCase());
          change(i,{name,...(match?{dosageForm:row.dosageForm||match.dosageForm,route:row.route||match.route}:{})});
        }}/></label>
        <label>Dosage form<input placeholder="Tablet / syrup" maxLength={40} value={row.dosageForm} onChange={e=>change(i,{dosageForm:e.target.value})}/></label>
        <label>Route<input placeholder="Oral / topical" maxLength={40} value={row.route} onChange={e=>change(i,{route:e.target.value})}/></label>
        <label>Dose<input placeholder="500 mg" maxLength={50} value={row.dose} onChange={e=>change(i,{dose:e.target.value})}/></label>
        <label>Frequency<input placeholder="As prescribed" maxLength={50} value={row.frequency} onChange={e=>change(i,{frequency:e.target.value})}/></label>
        <label>Duration (days)<input type="number" min={1} max={365} placeholder="Days" value={row.days} onChange={e=>change(i,{days:e.target.value})}/></label>
        <label>Quantity<input placeholder="e.g. 10 tablets" maxLength={40} value={row.quantity} onChange={e=>change(i,{quantity:e.target.value})}/></label>
        <label className="rx-instructions">Instructions<input placeholder="Doctor's instructions" maxLength={200} value={row.instructions} onChange={e=>change(i,{instructions:e.target.value})}/></label>
      </div>
      <div className="rx-row-actions"><button type="button" className="small secondary" onClick={()=>saveMedicineToCatalogue(i)}>Save to catalogue</button>
        <button type="button" className="small secondary" onClick={()=>remove(i)}>Remove medicine</button></div>
    </div>)}
    <datalist id="clinic-medicine-catalogue">{catalogue.map(m=><option key={m.id} value={m.name}/>)}</datalist>
    {rows.length<20 && <button type="button" className="small secondary" onClick={()=>setRows(r=>[...r,emptyRow()])}>+ Add medicine</button>}
    <label htmlFor="rx-advice">Advice <span className="opt">(optional)</span></label>
    <textarea id="rx-advice" className="rx-advice" maxLength={1000} placeholder="Doctor's advice and instructions" value={advice} onChange={e=>setAdvice(e.target.value)}/>
    <div className="notes-row">
      <button type="button" className="small" disabled={busy||!dirty} onClick={save}>Save prescription</button>
      <button type="button" className="small secondary" disabled={!rx||dirty} onClick={()=>setPrinting(true)}>Print</button>
      {rx && <button type="button" className="small secondary" onClick={()=>setShowVersions(v=>!v)}>{showVersions?'Hide':'Show'} previous versions ({rx.versions?.length ?? 0})</button>}
      {dirty && <span className="muted">Not saved yet</span>}
    </div>
    {showVersions && <div className="rx-versions"><h4>Previous saved versions</h4>
      {!rx?.versions?.length ? <p className="muted">No earlier versions.</p> : [...rx.versions].reverse().map((v,i)=><details key={`${v.savedAt}-${i}`}><summary>{new Date(v.savedAt).toLocaleString()}</summary>
        <ul>{v.items.map((m,n)=><li key={n}>{m.name} — {[m.dose,m.dosageForm,m.route,m.frequency,m.days?`${m.days} days`:'',m.quantity,m.instructions].filter(Boolean).join(' · ')}</li>)}</ul>{v.advice && <p>{v.advice}</p>}
      </details>)}
    </div>}
    {printing && rx && <div className="receipt rx">
      {data.clinic.logoUrl && <img className="document-logo" src={data.clinic.logoUrl} alt="Clinic logo" />}
      <h2>{data.clinic.name}</h2><p className="receipt-sub">{[data.clinic.address,data.clinic.phone].filter(Boolean).join(' | ')}</p>
      <p className="receipt-title">Prescription</p>
      <dl>{[['Patient',[data.patient.name,age,gender].filter(Boolean).join(', ')],['Date',formatDay(data.date)],['Token',`#${data.tokenNumber}`],['Doctor',[data.doctor.name,data.doctor.speciality].filter(Boolean).join(' - ')]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <p className="rx-mark">Rx</p><ol className="rx-list">{rx.items.map((m,i)=><li key={i}><b>{m.name}</b><div className="rx-detail">{[m.dose,m.dosageForm,m.route,m.frequency,m.days?`${m.days} days`:'',m.quantity,m.instructions].filter(Boolean).join(' · ')}</div></li>)}</ol>
      {rx.advice && <p className="rx-advice-print"><b>Advice:</b> {rx.advice}</p>}
      <div className="rx-sign"><span>{data.doctor.name}</span></div>
      {data.clinic.prescriptionFooter && <p className="receipt-sub">{data.clinic.prescriptionFooter}</p>}
      <div className="receipt-buttons"><button type="button" onClick={()=>window.print()}>Print / Save as PDF</button><button type="button" onClick={()=>setPrinting(false)}>Close</button></div>
    </div>}
  </div>;
}
