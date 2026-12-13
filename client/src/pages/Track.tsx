import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../api';
import { connectPatientSocket } from '../socket';
import { STATUS_LABEL } from '../format';
import { VisitStatus } from '../types';
import '../tracking.css';
import '../phase5.css';

// Only these fields ever come from the public API. No phone, no names, no notes.
interface Tracking {
  clinicName: string;
  clinicPhone: string;
  clinicAddress: string;
  doctorName: string;
  lastUpdatedAt: string;
  tokenNumber: number;
  status: VisitStatus;
  paymentPending?: boolean;
  patientsAhead: number;
  nowServing: number | null;
  estimatedWait: { minMinutes: number; maxMinutes: number } | null;
}

function Message({ t }: { t: Tracking }) {
  switch (t.status) {
    case 'called':
      return <div className="track-box called">Please go to the doctor's room.</div>;
    case 'in_consultation':
      return <div className="track-box in_consultation">You are with the doctor now.</div>;
    case 'done':
      return <div className="track-box done">Your visit is complete. Thank you, and get well soon.</div>;
    case 'cancelled':
      return <div className="track-box cancelled">This token was cancelled. Please ask at the reception.</div>;
    case 'no_show':
      return <div className="track-box no_show">You were marked as not present. Please ask at the reception.</div>;
    default:
      return (
        <div className="track-box waiting">
          {t.paymentPending
            ? 'Please pay the fee at reception to join the doctor’s queue.'
            : t.patientsAhead === 0
            ? 'You are next. Please stay nearby.'
            : t.patientsAhead === 1
              ? '1 patient is ahead of you.'
              : `${t.patientsAhead} patients are ahead of you.`}
        </div>
      );
  }
}

export default function Track() {
  const { trackingId = '' } = useParams();
  const [data, setData] = useState<Tracking | null>(null);
  const [error, setError] = useState('');
  const [live, setLive] = useState(false);
  const [retrying, setRetrying] = useState(false);

  const load = useCallback(async () => {
    setRetrying(true);
    try {
      setData(await api<Tracking>(`/public/track/${encodeURIComponent(trackingId)}`));
      setError('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      setError(/not found/i.test(msg) ? 'This link is not valid.' : 'Could not load your token. Please try again.');
    } finally { setRetrying(false); }
  }, [trackingId]);

  useEffect(() => {
    load();
    const socket = connectPatientSocket(trackingId);
    socket.on('connect', () => {
      setLive(true);
      load(); // catch up on anything missed while offline
    });
    socket.on('disconnect', () => setLive(false));
    socket.on('visit:updated', (update: Tracking) => {
      setData(update);
      setError('');
    });
    return () => {
      socket.close();
    };
  }, [trackingId, load]);

  if (error && !data) {
    return (
      <div className="track-page">
        <h1>ClinicQueue</h1>
        <div className="track-box cancelled">{error}</div>
      </div>
    );
  }
  if (!data) return <div className="track-page"><h1>ClinicQueue</h1><p>Loading your token...</p></div>;
  const progress = data.status === 'done' ? 100 : data.status === 'in_consultation' ? 75 : data.status === 'called' ? 50 : data.status === 'waiting' ? 25 : 0;

  return (
    <div className="track-page">
      <p className="track-clinic">{data.clinicName}</p>
      <p className="track-doctor">Dr. {data.doctorName.replace(/^dr\.?\s+/i, '')}</p>

      <div className="track-token-label">Your token</div>
      <div className="track-token">#{data.tokenNumber}</div>
      <div className="muted">Status: {STATUS_LABEL[data.status]}</div>
      <div className="track-progress" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${progress}%` }} /></div>
      <div className="track-progress-labels"><span>Waiting</span><span>Called</span><span>With doctor</span><span>Complete</span></div>

      <Message t={data} />

      <div className="track-stats">
        <div className="track-stat">
          <b>{data.nowServing !== null ? `#${data.nowServing}` : '-'}</b>
          <span>Now with the doctor</span>
        </div>
        <div className="track-stat">
          <b>{data.patientsAhead}</b>
          <span>Patients ahead</span>
        </div>
      </div>

      {data.estimatedWait && (
        <div className="track-estimate">
          <b>
            {data.estimatedWait.minMinutes === 0
              ? `Less than ${data.estimatedWait.maxMinutes} minutes`
              : `About ${data.estimatedWait.minMinutes} to ${data.estimatedWait.maxMinutes} minutes`}
          </b>
          <span>Estimated waiting time. This is only a guess and can change.</span>
        </div>
      )}

      <div className={`track-live ${live ? '' : 'off'}`}>
        {live ? 'Connected — updates arrive automatically.' : 'Connection lost. Trying to reconnect…'}
      </div>
      <p className="track-updated">Last updated: {new Date(data.lastUpdatedAt).toLocaleString()}</p>
      {data.clinicPhone && <p className="track-contact">Clinic contact: <a href={`tel:${data.clinicPhone}`}>{data.clinicPhone}</a></p>}
      {data.clinicAddress && <p className="track-contact">{data.clinicAddress}</p>}
      {error && <p role="alert">{error}</p>}
      <button type="button" className="secondary" disabled={retrying} onClick={load}>{retrying ? 'Refreshing…' : 'Refresh status'}</button>
    </div>
  );
}
