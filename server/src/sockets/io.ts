import { Server } from 'socket.io';

// Holds the one Socket.io server. Services ask for it here; if sockets are not
// started (for example in plain API tests) they simply do nothing.
let io: Server | null = null;

export const setIo = (server: Server | null) => {
  io = server;
};
export const getIo = () => io;

export const clinicRoom = (clinicId: string) => `clinic:${clinicId}`;
export const visitRoom = (trackingId: string) => `visit:${trackingId}`;
export const displayRoom = (clinicId: string) => `display:${clinicId}`;
