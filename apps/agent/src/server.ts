import { CORGI_ASSISTANT_ID } from '@corgi-ai/shared';
import { StartServerSchema, startServer } from '@langchain/langgraph-api/server';
import { fileURLToPath } from 'node:url';
import { env } from '@/env.ts';
import { createPoller } from '@/indexing/poller.ts';
import { processIndexingJob } from '@/indexing/process-job.ts';
import { indexingDeps, model } from '@/runtime.ts';

const { host, cleanup } = await startServer(
  StartServerSchema.parse({
    port: env.PORT,
    host: env.HOST,
    nWorkers: 10,
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    graphs: { [CORGI_ASSISTANT_ID]: './src/agent.ts:graph' },
    http: { cors: { allow_origins: env.CORS_ORIGINS } }
  })
);

process.stdout.write(`Corgi agent listening on http://${host}\n`);

const poller = createPoller({
  store: indexingDeps.store,
  process: (indexingJobId) => processIndexingJob(model, indexingDeps, indexingJobId),
  intervalMs: env.INDEXING_POLL_INTERVAL_MS,
  graceMs: env.INDEXING_POLL_GRACE_MS,
  log: (message) => process.stderr.write(`${message}\n`)
});

if (env.INDEXING_POLL_ENABLED) {
  poller.start();
  process.stdout.write(
    `Indexing poller running every ${String(env.INDEXING_POLL_INTERVAL_MS)}ms\n`
  );
}

let shuttingDown = false;
const shutdown = async () => {
  if (shuttingDown) return;
  shuttingDown = true;
  await poller.stop();
  await cleanup();
  process.exit(0);
};
process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
