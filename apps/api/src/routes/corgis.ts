import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { corgiListQuerySchema, type CorgiDetail, type CorgiPageResponse } from '@corgi-ai/shared';
import type { CorgiService } from '@/services/corgi/corgi.service.ts';
import { sendError, useSafeErrorHandler } from '@/utils/errors.ts';

const idSchema = z.uuid();

export interface CorgiRouteOptions {
  service: CorgiService;
}

export async function corgiRoutes(app: FastifyInstance, options: CorgiRouteOptions) {
  useSafeErrorHandler(app);

  app.get('/', async (request, reply) => {
    const query = corgiListQuerySchema.safeParse(request.query);
    if (!query.success) return sendError(reply, 400, 'Invalid query');
    const payload: CorgiPageResponse = await options.service.list(query.data);
    return reply.send(payload);
  });

  app.get<{ Params: { id: string } }>('/:id', async (request, reply) => {
    const id = idSchema.safeParse(request.params.id);
    const corgi = id.success ? await options.service.get(id.data) : null;
    if (!corgi) return sendError(reply, 404, 'Corgi not found');
    const payload: CorgiDetail = corgi;
    return reply.send(payload);
  });

  app.get<{ Params: { id: string } }>('/:id/image', async (request, reply) => {
    const id = idSchema.safeParse(request.params.id);
    const image = id.success ? await options.service.image(id.data) : null;
    if (!image) return sendError(reply, 404, 'Image not found');
    return reply.type(image.mimeType).header('cache-control', 'no-cache').send(image.content);
  });
}
