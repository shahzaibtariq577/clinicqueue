import http from 'http';
import { app } from './app';
import { connectDb } from './config/db';
import { env } from './config/env';
import { initSockets } from './sockets';

async function main() {
  await connectDb();
  // Express and Socket.io share one HTTP server (one port).
  const server = http.createServer(app);
  initSockets(server);
  server.listen(env.PORT, () => console.log(`ClinicQueue API listening on port ${env.PORT}`));
}

main().catch((err) => {
  console.error('Failed to start server:', err instanceof Error ? err.message : err);
  process.exit(1);
});
