import Fastify from 'fastify';
import { initApi } from '@/api.ts';
import { createDatabase } from '@/db/client.ts';
import { createPgTransactionRunner, daosOver } from '@/dao/transaction-runner.ts';
import { env } from '@/env.ts';
import { DefaultCorgiService } from '@/services/corgi/corgi.service.ts';
import { createIndexingJobService } from '@/services/indexing-job/indexing-job.service.ts';
import { DefaultJobService } from '@/services/job/job.service.ts';
import { LocalImageStore } from '@/storage/image-store.ts';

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
    const images = new LocalImageStore(env.IMAGE_STORAGE_DIR);
    const corgis = new DefaultCorgiService(daos.corgis, images, daos.documents);
    await initApi(app, {
      database,
      jobs: new DefaultJobService(transactions, daos.jobs, env.JOB_MAX_ATTEMPTS),
      indexingJobs: createIndexingJobService({
        transactions,
        indexingJobs: daos.indexingJobs,
        documents: daos.documents,
        jobs: daos.jobs,
        corgis,
        images,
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
