import type { FastifyInstance, FastifyReply } from 'fastify';
import type { ApiErrorResponse } from '@corgi-ai/shared';

export function sendError(reply: FastifyReply, status: number, error: string) {
  const body: ApiErrorResponse = { error };
  return reply.code(status).send(body);
}

// Fastify's default handler puts error.message in a 500 body, which for a database error can
// carry SQL and connection details. Client errors (4xx) keep their own message.
export function useSafeErrorHandler(app: FastifyInstance) {
  app.setErrorHandler((err: { statusCode?: number; message: string }, request, reply) => {
    const status = err.statusCode ?? 500;
    if (status >= 500) {
      request.log.error({ err }, 'Request failed');
      return sendError(reply, 500, 'Internal server error');
    }
    return sendError(reply, status, err.message);
  });
}
