import { app } from './app';
import { connectDb } from './config/db';
import { env } from './config/env';

async function main() {
  await connectDb();
  app.listen(env.PORT, () => console.log(`ClinicQueue API listening on port ${env.PORT}`));
}

main().catch((err) => {
  console.error('Failed to start server:', err instanceof Error ? err.message : err);
  process.exit(1);
});
