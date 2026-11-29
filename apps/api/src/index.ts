import Fastify from 'fastify';
import { initApi } from '@/api.ts';
import { createDatabase } from '@/db/client.ts';
import { env } from '@/env.ts';

const app = Fastify({
  logger: true
});

const database = createDatabase(env.DATABASE_URL, (err) => {
  app.log.error({ err }, 'Idle database client error');
});
app.addHook('onClose', async () => {
  await database.close();
});

const start = async () => {
  try {
    await initApi(app, { database });
    await app.listen({ port: env.PORT, host: env.HOST });
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
};

void start();
