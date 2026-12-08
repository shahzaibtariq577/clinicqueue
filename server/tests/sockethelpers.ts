import http from 'http';
import { AddressInfo } from 'net';
import { io as connect, Socket } from 'socket.io-client';
import { app } from '../src/app';
import { closeSockets, initSockets } from '../src/sockets';

let server: http.Server;
const open: Socket[] = [];

export async function startSocketServer(): Promise<string> {
  server = http.createServer(app);
  initSockets(server);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  return `http://localhost:${(server.address() as AddressInfo).port}`;
}

export async function stopSocketServer() {
  open.forEach((s) => s.close());
  open.length = 0;
  await closeSockets();
  await new Promise<void>((resolve) => server.close(() => resolve()));
}

/** Connects and waits. Resolves with the socket if accepted, rejects with the error message if refused. */
export function connectSocket(url: string, auth: Record<string, unknown>): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = connect(url, { auth, reconnection: false, transports: ['websocket'] });
    open.push(socket);
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', (err) => {
      socket.close();
      reject(new Error(err.message));
    });
  });
}

/** Collects every event of one name that arrives on the socket. */
export function collect<T = unknown>(socket: Socket, event: string): T[] {
  const received: T[] = [];
  socket.on(event, (data: T) => received.push(data));
  return received;
}

export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Waits until list has at least n items (or fails after ms). */
export async function until(list: unknown[], n = 1, ms = 3000) {
  const start = Date.now();
  while (list.length < n) {
    if (Date.now() - start > ms) throw new Error(`Expected ${n} event(s), got ${list.length}`);
    await wait(20);
  }
}
