import { io, Socket } from 'socket.io-client';

/**
 * Where the Socket.io server lives.
 *  - Deployment: set VITE_SOCKET_URL, or VITE_API_URL (a trailing "/api" is removed).
 *  - Development: the API runs on port 5000 of the same computer.
 */
function socketUrl(): string {
  const explicit = import.meta.env.VITE_SOCKET_URL as string | undefined;
  if (explicit) return explicit;
  const apiUrl = import.meta.env.VITE_API_URL as string | undefined;
  if (apiUrl) return apiUrl.replace(/\/api\/?$/, '');
  if (import.meta.env.DEV) return `${window.location.protocol}//${window.location.hostname}:5000`;
  return window.location.origin;
}

/** For staff pages: logged-in connection. The server decides the room from the token. */
export function connectStaffSocket(): Socket {
  return io(socketUrl(), { auth: { token: localStorage.getItem('clinicqueue_token') ?? '' } });
}

/** For the public patient page: no login, only the tracking id. */
export function connectPatientSocket(trackingId: string): Socket {
  return io(socketUrl(), { auth: { trackingId } });
}

/** Public waiting-room display connection. The server permits only the clinic's anonymous display room. */
export function connectDisplaySocket(clinicId: string): Socket {
  return io(socketUrl(), { auth: { displayClinicId: clinicId } });
}
