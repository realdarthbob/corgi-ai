import { CORGI_ASSISTANT_ID } from '@corgi-ai/shared';
import { StartServerSchema, startServer } from '@langchain/langgraph-api/server';
import { fileURLToPath } from 'node:url';
import { env } from '@/env.ts';

const { host } = await startServer(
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
