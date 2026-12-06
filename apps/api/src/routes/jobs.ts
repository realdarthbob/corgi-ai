import multipart from '@fastify/multipart';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  MAX_FILE_BYTES,
  MAX_FILES_PER_JOB,
  jobListQuerySchema,
  jobSubmissionMetadataSchema,
  type JobDetail,
  type JobPageResponse,
  type JobSubmissionResponse
} from '@corgi-ai/shared';
import type { InvalidFile, JobService, SubmittedFile } from '@/services/job/job.service.ts';
import { sendError, useSafeErrorHandler } from '@/utils/errors.ts';

export interface JobRouteOptions {
  service: JobService;
}

const idSchema = z.uuid();

const PROBLEM_TEXT: Record<InvalidFile['problem'], string> = {
  unsupported_type: 'unsupported type',
  too_large: `larger than ${String(MAX_FILE_BYTES / (1024 * 1024))} MB`
};

export async function jobRoutes(app: FastifyInstance, options: JobRouteOptions) {
  useSafeErrorHandler(app);
  const { service } = options;
  // One byte over the limit with throwFileSizeLimit off delivers an oversized file as a
  // truncated buffer instead of aborting the request, so the service can name every bad file.
  await app.register(multipart, {
    throwFileSizeLimit: false,
    limits: { fileSize: MAX_FILE_BYTES + 1, files: MAX_FILES_PER_JOB, fields: 5 }
  });

  app.post('/', async (request, reply) => {
    if (!request.isMultipart()) {
      return sendError(reply, 400, 'Expected a multipart/form-data upload');
    }

    const files: SubmittedFile[] = [];
    let metadataText: string | undefined;
    try {
      for await (const part of request.parts()) {
        if (part.type === 'file') {
          // Always drained, even for an unexpected field, so the stream is consumed.
          const content = await part.toBuffer();
          if (part.fieldname === 'file') {
            files.push({ filename: part.filename, declaredMimeType: part.mimetype, content });
          }
        } else if (part.fieldname === 'metadata' && typeof part.value === 'string') {
          metadataText = part.value;
        }
      }
    } catch (err) {
      if (err instanceof app.multipartErrors.FilesLimitError) {
        return sendError(reply, 400, `A job takes at most ${String(MAX_FILES_PER_JOB)} files`);
      }
      throw err;
    }

    if (files.length === 0) return sendError(reply, 400, 'At least one "file" part is required');

    let rawMetadata: unknown = {};
    if (metadataText !== undefined) {
      try {
        rawMetadata = JSON.parse(metadataText);
      } catch {
        return sendError(reply, 400, 'The "metadata" field must be valid JSON');
      }
    }
    const metadata = jobSubmissionMetadataSchema.safeParse(rawMetadata);
    if (!metadata.success) return sendError(reply, 400, 'Invalid "metadata" field');

    const outcome = await service.submit({ metadata: metadata.data, files });
    if (outcome.kind === 'invalid_request') return sendError(reply, 400, outcome.reason);
    if (outcome.kind === 'invalid_files') {
      const rejected = outcome.files
        .map((file) => `${file.filename} (${PROBLEM_TEXT[file.problem]})`)
        .join(', ');
      if (outcome.files.some((file) => file.problem === 'unsupported_type')) {
        return sendError(
          reply,
          415,
          `Rejected files: ${rejected}. Supported types: ${outcome.supported.join(', ')}`
        );
      }
      return sendError(reply, 413, `Rejected files: ${rejected}`);
    }
    const payload: JobSubmissionResponse = outcome.response;
    return reply.code(201).send(payload);
  });

  app.get('/', async (request, reply) => {
    const query = jobListQuerySchema.safeParse(request.query);
    if (!query.success) return sendError(reply, 400, 'Invalid query');
    const payload: JobPageResponse = await service.list(query.data);
    return reply.send(payload);
  });

  app.get<{ Params: { id: string } }>('/:id', async (request, reply) => {
    const id = idSchema.safeParse(request.params.id);
    const job = id.success ? await service.get(id.data) : null;
    if (!job) return sendError(reply, 404, 'Job not found');
    const payload: JobDetail = job;
    return reply.send(payload);
  });
}
