import { Server as HttpServer } from 'http';
import { Server } from 'socket.io';
import { env } from '../config/env';
import { User } from '../models/User';
import { Clinic } from '../models/Clinic';
import { Visit } from '../models/Visit';
import { verifyToken } from '../utils/jwt';
import { isTrackingId } from '../utils/trackingId';
import { clinicRoom, displayRoom, setIo, visitRoom } from './io';

/**
 * Starts Socket.io on the same HTTP server as Express.
 *  - Staff connect with { token }: checked like the API does, join clinic:<clinicId> (from the token).
 *  - Patients connect with { trackingId }: join visit:<trackingId> (only their own).
 *  - Waiting-room displays connect with { displayClinicId }: join a clinic's anonymous display room.
 * Anything else is refused. Clients can never choose a room themselves.
 */
export function initSockets(httpServer: HttpServer): Server {
  const io = new Server(httpServer, {
    cors: { origin: env.CLIENT_URL },
    maxHttpBufferSize: 10_000,
  });

  io.use(async (socket, next) => {
    try {
      const auth = (socket.handshake.auth ?? {}) as { token?: unknown; trackingId?: unknown; displayClinicId?: unknown };

      if (auth.token !== undefined) {
        if (typeof auth.token !== 'string') return next(new Error('Unauthorized'));
        const payload = verifyToken(auth.token);
        const user = await User.findOne({
          _id: payload.userId,
          clinicId: payload.clinicId,
          isActive: true,
        }).select('_id');
        if (!user) return next(new Error('Unauthorized'));
        socket.data.room = clinicRoom(payload.clinicId);
        return next();
      }

      if (typeof auth.displayClinicId === 'string' && /^[a-f\d]{24}$/i.test(auth.displayClinicId)) {
        const exists = await Clinic.exists({ _id: auth.displayClinicId });
        if (!exists) return next(new Error('Unauthorized'));
        socket.data.room = displayRoom(auth.displayClinicId);
        return next();
      }

      if (isTrackingId(auth.trackingId)) {
        const exists = await Visit.exists({ trackingId: auth.trackingId });
        if (!exists) return next(new Error('Unauthorized'));
        socket.data.room = visitRoom(auth.trackingId);
        return next();
      }

      return next(new Error('Unauthorized'));
    } catch {
      return next(new Error('Unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    socket.join(socket.data.room as string);
  });

  setIo(io);
  return io;
}

export async function closeSockets(): Promise<void> {
  const { getIo } = await import('./io');
  const io = getIo();
  if (io) await io.close();
  setIo(null);
}
