import Fastify from 'fastify';
import { initApi } from '@/api.ts';
import { createDatabase } from '@/db/client.ts';
import { createPgTransactionRunner, daosOver } from '@/dao/transaction-runner.ts';
import { env } from '@/env.ts';
import { createCorgiService } from '@/services/corgi.service.ts';
import { createDocumentService } from '@/services/document.service.ts';
import { createJobService } from '@/services/job.service.ts';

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
    const daos = daosOver(database.pool);
    const transactions = createPgTransactionRunner(database.pool);
    const corgis = createCorgiService({ corgis: daos.corgis });
    await initApi(app, {
      database,
      documents: createDocumentService({ transactions }),
      jobs: createJobService({
        transactions,
        jobs: daos.jobs,
        documents: daos.documents,
        corgis,
        leaseSeconds: env.JOB_LEASE_SECONDS,
        maxAttempts: env.JOB_MAX_ATTEMPTS
      }),
      corgis
    });
    await app.listen({ port: env.PORT, host: env.HOST });
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
};

void start();
