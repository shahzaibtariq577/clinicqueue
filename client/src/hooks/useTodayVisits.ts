import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { connectStaffSocket } from '../socket';
import { Visit } from '../types';

/**
 * Today's tokens for the front desk.
 * - Reloads when the server says "queue:updated" (Socket.io).
 * - `live` is true ONLY while the socket is really connected.
 * - `lastLoaded` is when the list was last fetched, so the page can say "Last refreshed".
 * - A slow 60-second reload stays as a safety net.
 */
export function useTodayVisits(doctorId = '') {
  const [visits, setVisits] = useState<Visit[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [live, setLive] = useState(false);
  const [lastLoaded, setLastLoaded] = useState<Date | null>(null);

  const load = useCallback(async () => {
    try {
      const qs = doctorId ? `?doctorId=${doctorId}` : '';
      const data = await api<{ visits: Visit[] }>(`/visits${qs}`);
      setVisits(data.visits);
      setError('');
      setLastLoaded(new Date());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the queue');
    } finally {
      setLoading(false);
    }
  }, [doctorId]);

  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
    load();
  }, [load]);

  useEffect(() => {
    const socket = connectStaffSocket();
    socket.on('connect', () => {
      setLive(true);
      loadRef.current();
    });
    socket.on('disconnect', () => setLive(false));
    socket.on('queue:updated', () => loadRef.current());
    const fallback = setInterval(() => loadRef.current(), 60000);
    return () => {
      clearInterval(fallback);
      socket.close();
    };
  }, []);

  return { visits, loading, error, live, lastLoaded, reload: load };
}

/** A clock value that updates every 30 seconds, so wait times keep moving. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);
  return now;
}
