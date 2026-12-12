import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../api';
import { connectDisplaySocket } from '../socket';
import '../waitingRoom.css';

type DisplayData = {
  clinicName: string;
  date: string;
  doctors: Array<{
    doctorName: string;
    nowServing: number | null;
    waiting: Array<{ tokenNumber: number; status: 'waiting' | 'called' }>;
  }>;
};

export default function QueueDisplay() {
  const { clinicId = '' } = useParams();
  const [data, setData] = useState<DisplayData | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      setData(await api<DisplayData>(`/public/display/${clinicId}`));
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Display unavailable');
    }
  }, [clinicId]);

  useEffect(() => {
    if (!clinicId) return;
    void load();
    const socket = connectDisplaySocket(clinicId);
    socket.on('display:updated', load);
    const fallback = window.setInterval(load, 30000);
    return () => {
      window.clearInterval(fallback);
      socket.close();
    };
  }, [clinicId, load]);

  if (error && !data) return <main className="waiting-room"><h1>Waiting room display</h1><p>{error}</p></main>;
  return (
    <main className="waiting-room">
      <header className="waiting-room-header">
        <div><p className="waiting-room-kicker">LIVE QUEUE</p><h1>{data?.clinicName ?? 'ClinicQueue'}</h1></div>
        <div className="waiting-room-date">{data?.date ?? ''}</div>
      </header>
      {error && <p className="waiting-room-error">Live connection unavailable. Reconnecting…</p>}
      <section className="waiting-room-grid">
        {(data?.doctors ?? []).map((doctor) => (
          <article className="waiting-room-doctor" key={doctor.doctorName}>
            <h2>{doctor.doctorName}</h2>
            <div className="waiting-room-serving">
              <span>NOW SERVING</span>
              <strong>{doctor.nowServing === null ? '—' : `#${doctor.nowServing}`}</strong>
            </div>
            <h3>UP NEXT</h3>
            <div className="waiting-room-tokens">
              {doctor.waiting.filter((v) => v.status === 'waiting' || v.status === 'called').slice(0, 8).map((v) => (
                <span className={v.status === 'called' ? 'called' : ''} key={`${v.tokenNumber}-${v.status}`}>#{v.tokenNumber}</span>
              ))}
              {doctor.waiting.length === 0 && <span className="waiting-room-empty">No patients waiting</span>}
            </div>
          </article>
        ))}
      </section>
      <footer className="waiting-room-footer">Please keep your token number ready. Thank you for your patience.</footer>
    </main>
  );
}
