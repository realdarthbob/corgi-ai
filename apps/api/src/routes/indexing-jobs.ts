import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  indexingJobResultSchema,
  indexingJobStatusSchema,
  type ClaimedIndexingJob,
  type IndexingJob,
  type IndexingJobListResponse
} from '@corgi-ai/shared';
import type { IndexingJobService } from '@/services/indexing-job/indexing-job.service.ts';
import { sendError, useSafeErrorHandler } from '@/utils/errors.ts';

export interface IndexingJobRouteOptions {
  service: IndexingJobService;
}

const idSchema = z.uuid();
const listQuerySchema = z.object({
  status: indexingJobStatusSchema.default('pending'),
  limit: z.coerce.number().int().min(1).max(100).default(20)
});

// A result carries one 1024-float vector per chunk (about 20 KB each as JSON), far past
// Fastify's 1 MB default.
const RESULT_BODY_LIMIT = 32 * 1024 * 1024;

export async function indexingJobRoutes(app: FastifyInstance, options: IndexingJobRouteOptions) {
  useSafeErrorHandler(app);
  const { service } = options;

  app.get('/', async (request, reply) => {
    const query = listQuerySchema.safeParse(request.query);
    if (!query.success) return sendError(reply, 400, 'Invalid query');
    const payload: IndexingJobListResponse = await service.list(query.data);
    return reply.send(payload);
  });

  app.get<{ Params: { id: string } }>('/:id', async (request, reply) => {
    const id = idSchema.safeParse(request.params.id);
    const job = id.success ? await service.get(id.data) : null;
    if (!job) return sendError(reply, 404, 'Job not found');
    const payload: IndexingJob = job;
    return reply.send(payload);
  });

  app.post<{ Params: { id: string } }>('/:id/claim', async (request, reply) => {
    const id = idSchema.safeParse(request.params.id);
    if (!id.success) return sendError(reply, 404, 'Job not found');
    const outcome = await service.claim(id.data);
    if (outcome.kind === 'not_found') return sendError(reply, 404, 'Job not found');
    if (outcome.kind === 'not_claimable') return sendError(reply, 409, 'Job is not claimable');
    const payload: ClaimedIndexingJob = outcome.job;
    return reply.send(payload);
  });

  app.post<{ Params: { id: string } }>(
    '/:id/result',
    { bodyLimit: RESULT_BODY_LIMIT },
    async (request, reply) => {
      const id = idSchema.safeParse(request.params.id);
      if (!id.success) return sendError(reply, 404, 'Job not found');
      const result = indexingJobResultSchema.safeParse(request.body);
      if (!result.success) {
        const issues = result.error.issues
          .slice(0, 5)
          .map((issue) => `${issue.path.join('.')}: ${issue.message}`);
        return sendError(reply, 400, `Invalid result: ${issues.join('; ')}`);
      }
      const outcome = await service.recordResult(id.data, result.data);
      if (outcome.kind === 'not_found') return sendError(reply, 404, 'Job not found');
      if (outcome.kind === 'not_processing') {
        return sendError(reply, 409, 'Job is not being processed');
      }
      const payload: IndexingJob = outcome.job;
      return reply.send(payload);
    }
  );
}
