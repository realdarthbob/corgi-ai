import multipart from '@fastify/multipart';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { DocumentSubmissionResponse } from '@corgi-ai/shared';
import { MAX_FILE_BYTES, type DocumentService } from '@/services/document.service.ts';
import { sendError, useSafeErrorHandler } from '@/utils/errors.ts';

export interface DocumentRouteOptions {
  service: DocumentService;
}

const notesSchema = z.string().trim().max(10_000);

export async function documentRoutes(app: FastifyInstance, options: DocumentRouteOptions) {
  useSafeErrorHandler(app);
  await app.register(multipart, { limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 5 } });

  app.post('/', async (request, reply) => {
    if (!request.isMultipart()) {
      return sendError(reply, 400, 'Expected a multipart/form-data upload');
    }

    let file: { filename: string; mimeType: string; buffer: Buffer } | undefined;
    let notes: string | undefined;
    for await (const part of request.parts()) {
      if (part.type === 'file') {
        // Always drained, even for an unexpected field, so the stream is consumed.
        const buffer = await part.toBuffer();
        if (part.fieldname === 'file') {
          file = { filename: part.filename, mimeType: part.mimetype, buffer };
        }
      } else if (part.fieldname === 'notes' && typeof part.value === 'string') {
        notes = part.value;
      }
    }

    if (!file) return sendError(reply, 400, 'A "file" part is required');
    const parsedNotes = notesSchema.safeParse(notes ?? '');
    if (!parsedNotes.success) return sendError(reply, 400, 'Notes are too long');

    const outcome = await options.service.submit({
      filename: file.filename,
      declaredMimeType: file.mimeType,
      content: file.buffer,
      notes: parsedNotes.data === '' ? null : parsedNotes.data
    });
    if (outcome.kind === 'unsupported_type') {
      return sendError(
        reply,
        415,
        `Unsupported file type. Supported types: ${outcome.supported.join(', ')}`
      );
    }
    if (outcome.kind === 'too_large') {
      return sendError(reply, 413, 'File is too large (limit 10 MB)');
    }
    const payload: DocumentSubmissionResponse = outcome.ids;
    return reply.code(201).send(payload);
  });
}
