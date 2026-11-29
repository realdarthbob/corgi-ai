import type { FastifyInstance } from 'fastify';
import { healthRoutes, type HealthCheckedDatabase } from '@/routes/health.ts';

// Dependencies are injected so tests can build the app without DATABASE_URL or a server.
export interface ApiDeps {
  database: HealthCheckedDatabase;
}

export async function initApi(app: FastifyInstance, deps: ApiDeps) {
  app.get('/', async () => {
    return { status: 'Corgi AI server is running smoothly!' };
  });

  await app.register(healthRoutes, { prefix: '/api/v1/health', database: deps.database });
}
