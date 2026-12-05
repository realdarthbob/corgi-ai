import type { FastifyInstance } from 'fastify';
import type { CorgiListResponse } from '@corgi-ai/shared';
import type { CorgiService } from '@/services/corgi.service.ts';
import { useSafeErrorHandler } from '@/utils/errors.ts';

export interface CorgiRouteOptions {
  service: CorgiService;
}

export async function corgiRoutes(app: FastifyInstance, options: CorgiRouteOptions) {
  useSafeErrorHandler(app);

  app.get('/', async (_request, reply) => {
    const payload: CorgiListResponse = await options.service.list();
    return reply.send(payload);
  });
}
