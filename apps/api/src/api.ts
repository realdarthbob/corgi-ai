import type { FastifyInstance } from 'fastify';
import { corgiRoutes } from '@/routes/corgis.ts';
import { healthRoutes, type HealthCheckedDatabase } from '@/routes/health.ts';
import { indexingJobRoutes } from '@/routes/indexing-jobs.ts';
import { jobRoutes } from '@/routes/jobs.ts';
import type { CorgiService } from '@/services/corgi/corgi.service.ts';
import type { IndexingJobService } from '@/services/indexing-job/indexing-job.service.ts';
import type { JobService } from '@/services/job/job.service.ts';

export interface ApiDeps {
  database: HealthCheckedDatabase;
  jobs: JobService;
  indexingJobs: IndexingJobService;
  corgis: CorgiService;
}

export async function initApi(app: FastifyInstance, deps: ApiDeps) {
  app.get('/', async () => {
    return { status: 'Corgi AI server is running smoothly!' };
  });

  await app.register(healthRoutes, { prefix: '/api/v1/health', database: deps.database });
  await app.register(jobRoutes, { prefix: '/api/v1/jobs', service: deps.jobs });
  await app.register(indexingJobRoutes, {
    prefix: '/api/v1/indexing-jobs',
    service: deps.indexingJobs
  });
  await app.register(corgiRoutes, { prefix: '/api/v1/corgis', service: deps.corgis });
}
