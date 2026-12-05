import type { FastifyInstance } from 'fastify';
import { corgiRoutes } from '@/routes/corgis.ts';
import { documentRoutes } from '@/routes/documents.ts';
import { healthRoutes, type HealthCheckedDatabase } from '@/routes/health.ts';
import { jobRoutes } from '@/routes/jobs.ts';
import type { CorgiService } from '@/services/corgi.service.ts';
import type { DocumentService } from '@/services/document.service.ts';
import type { JobService } from '@/services/job.service.ts';

export interface ApiDeps {
  database: HealthCheckedDatabase;
  documents: DocumentService;
  jobs: JobService;
  corgis: CorgiService;
}

export async function initApi(app: FastifyInstance, deps: ApiDeps) {
  app.get('/', async () => {
    return { status: 'Corgi AI server is running smoothly!' };
  });

  await app.register(healthRoutes, { prefix: '/api/v1/health', database: deps.database });
  await app.register(documentRoutes, { prefix: '/api/v1/documents', service: deps.documents });
  await app.register(jobRoutes, { prefix: '/api/v1/jobs', service: deps.jobs });
  await app.register(corgiRoutes, { prefix: '/api/v1/corgis', service: deps.corgis });
}
