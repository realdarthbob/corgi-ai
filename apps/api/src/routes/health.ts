import type { FastifyInstance } from 'fastify';
import type { HealthResponse } from '@corgi-ai/shared';

export interface HealthCheckedDatabase {
  ping(): Promise<void>;
}

export interface HealthRouteOptions {
  database: HealthCheckedDatabase;
}

const PING_TIMEOUT_MS = 2000;

async function withTimeout(promise: Promise<void>, ms: number) {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Database ping timed out after ${String(ms)}ms`));
    }, ms);
  });
  try {
    await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export async function healthRoutes(app: FastifyInstance, options: HealthRouteOptions) {
  app.get('/', async (request, reply) => {
    try {
      await withTimeout(options.database.ping(), PING_TIMEOUT_MS);
    } catch (err) {
      // Details stay in the server log; the client only learns that the check failed
      request.log.error({ err }, 'Database health check failed');
      const body: HealthResponse = { status: 'error' };
      return reply.code(503).send(body);
    }
    const body: HealthResponse = { status: 'ok' };
    return reply.code(200).send(body);
  });
}
