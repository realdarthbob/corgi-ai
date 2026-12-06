import { z } from 'zod';
import {
  MAX_FILE_BYTES,
  MAX_FILES_PER_JOB,
  MAX_JOB_NAME_LENGTH,
  MAX_NOTE_LENGTH
} from './files.ts';

// Fixed by the pgvector column type and the embedding provider; changing it needs a migration
// and a re-embed of every chunk.
export const EMBEDDING_DIMENSIONS = 1024;

export const corgiBreedSchema = z.enum(['pembroke', 'cardigan']);

export const documentKindSchema = z.enum([
  'vet_record',
  'vaccination',
  'pedigree',
  'feeding_plan',
  'training_note',
  'other'
]);

export const indexingJobStatusSchema = z.enum(['pending', 'processing', 'succeeded', 'failed']);
export const indexingJobOutcomeSchema = z.enum(['accepted', 'rejected']);

export const corgiProfileSchema = z.object({
  name: z.string().trim().min(1),
  breed: corgiBreedSchema.nullable(),
  birthDate: z.iso.date().nullable(),
  description: z.string()
});

export const corgiListItemSchema = corgiProfileSchema.extend({
  id: z.string().min(1),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime()
});

export const indexingJobSchema = z.object({
  id: z.string().min(1),
  documentId: z.string().min(1),
  status: indexingJobStatusSchema,
  outcome: indexingJobOutcomeSchema.nullable(),
  reason: z.string().nullable(),
  corgiId: z.string().nullable(),
  attempts: z.number().int().nonnegative(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime()
});

export const indexingJobListResponseSchema = z.array(indexingJobSchema);

export const jobStatusSchema = z.enum(['processing', 'succeeded', 'partially_completed', 'failed']);

function optionalText(max: number) {
  return z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => (value === undefined || value === '' ? null : value));
}

export const jobSubmissionMetadataSchema = z.object({
  name: optionalText(MAX_JOB_NAME_LENGTH),
  notes: optionalText(MAX_NOTE_LENGTH),
  hints: z.array(optionalText(MAX_NOTE_LENGTH)).max(MAX_FILES_PER_JOB).default([])
});

export const jobSubmissionResponseSchema = z.object({
  jobId: z.string().min(1),
  documentIds: z.array(z.string().min(1)).min(1).max(MAX_FILES_PER_JOB)
});

export const jobSchema = z.object({
  id: z.string().min(1),
  name: z.string().nullable(),
  notes: z.string().nullable(),
  status: jobStatusSchema,
  documentCount: z.number().int().min(1),
  succeededCount: z.number().int().nonnegative(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime()
});

const pageMetaSchema = z.object({
  total: z.number().int().nonnegative(),
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1)
});

const pageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20)
});

export const jobListQuerySchema = pageQuerySchema.extend({
  status: jobStatusSchema.optional()
});

export const corgiListQuerySchema = pageQuerySchema.extend({
  q: z.string().trim().min(1).optional()
});

export const jobPageResponseSchema = pageMetaSchema.extend({
  items: z.array(jobSchema)
});

export const corgiPageResponseSchema = pageMetaSchema.extend({
  items: z.array(corgiListItemSchema)
});

export const jobDocumentSchema = z.object({
  documentId: z.string().min(1),
  indexingJobId: z.string().min(1),
  filename: z.string(),
  mimeType: z.string(),
  byteSize: z.number().int().nonnegative(),
  hint: z.string().nullable(),
  title: z.string().nullable(),
  documentKind: documentKindSchema.nullable(),
  documentDate: z.iso.date().nullable(),
  submittedAt: z.iso.datetime(),
  status: indexingJobStatusSchema,
  outcome: indexingJobOutcomeSchema.nullable(),
  reason: z.string().nullable(),
  corgiId: z.string().nullable(),
  attempts: z.number().int().nonnegative()
});

export const jobDetailSchema = jobSchema.extend({
  maxAttempts: z.number().int().positive(),
  documents: z.array(jobDocumentSchema).min(1).max(MAX_FILES_PER_JOB)
});

export class CorgiImages {
  static path(id: string): string {
    return `/api/v1/corgis/${id}/image`;
  }
}

export const corgiDocumentSchema = z.object({
  documentId: z.string().min(1),
  filename: z.string(),
  mimeType: z.string(),
  title: z.string().nullable(),
  documentKind: documentKindSchema.nullable(),
  documentDate: z.iso.date().nullable(),
  submittedAt: z.iso.datetime()
});

export const corgiDetailSchema = corgiListItemSchema
  .extend({
    imageUrl: z.string().nullable(),
    documents: z.array(corgiDocumentSchema)
  })
  .refine((d) => d.imageUrl === null || d.imageUrl === CorgiImages.path(d.id));

export const apiErrorResponseSchema = z.object({ error: z.string() });

export const claimedIndexingJobSchema = z.object({
  jobId: z.string().min(1),
  documentId: z.string().min(1),
  filename: z.string(),
  mimeType: z.string(),
  notes: z.string().nullable(),
  contentBase64: z.string(),
  attempts: z.number().int().positive()
});

export const parsedDocumentSchema = z.object({
  markdown: z.string().trim().min(1),
  title: z.string().nullable(),
  documentKind: documentKindSchema,
  documentDate: z.iso.date().nullable()
});

export const embeddingVectorSchema = z.array(z.number()).length(EMBEDDING_DIMENSIONS);

export const documentChunkSchema = z.object({
  chunkIndex: z.number().int().nonnegative(),
  content: z.string().min(1),
  embedding: embeddingVectorSchema
});

export const corgiPhotoSchema = z.object({
  mimeType: z.literal('image/jpeg'),
  contentBase64: z
    .base64()
    .min(1)
    .max(Math.ceil(MAX_FILE_BYTES / 3) * 4)
    .refine(
      (value) =>
        (value.length / 4) * 3 - (value.length - value.replace(/=+$/, '').length) <= MAX_FILE_BYTES
    )
});

export const indexingJobResultSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('accepted'),
    corgi: corgiProfileSchema,
    parsed: parsedDocumentSchema,
    chunks: z.array(documentChunkSchema).min(1),
    photo: corgiPhotoSchema.optional()
  }),
  z.object({ kind: z.literal('rejected'), reason: z.string().trim().min(1) }),
  z.object({ kind: z.literal('failed'), reason: z.string().trim().min(1) })
]);

export const classifierOutputSchema = z.object({
  isDog: z.boolean(),
  isCorgi: z.boolean(),
  confidence: z.number().min(0).max(1),
  breed: corgiBreedSchema.optional(),
  reason: z.string()
});

export type CorgiBreed = z.infer<typeof corgiBreedSchema>;
export type DocumentKind = z.infer<typeof documentKindSchema>;
export type ParsedDocument = z.infer<typeof parsedDocumentSchema>;
export type IndexingJobStatus = z.infer<typeof indexingJobStatusSchema>;
export type IndexingJobOutcome = z.infer<typeof indexingJobOutcomeSchema>;
export type CorgiPhoto = z.infer<typeof corgiPhotoSchema>;
export type CorgiProfile = z.infer<typeof corgiProfileSchema>;
export type CorgiListItem = z.infer<typeof corgiListItemSchema>;
export type IndexingJob = z.infer<typeof indexingJobSchema>;
export type IndexingJobListResponse = z.infer<typeof indexingJobListResponseSchema>;
export type ApiErrorResponse = z.infer<typeof apiErrorResponseSchema>;
export type ClaimedIndexingJob = z.infer<typeof claimedIndexingJobSchema>;
export type DocumentChunk = z.infer<typeof documentChunkSchema>;
export type IndexingJobResult = z.infer<typeof indexingJobResultSchema>;
export type ClassifierOutput = z.infer<typeof classifierOutputSchema>;
export type JobStatus = z.infer<typeof jobStatusSchema>;
export type Job = z.infer<typeof jobSchema>;
export type JobSubmissionMetadata = z.infer<typeof jobSubmissionMetadataSchema>;
export type JobSubmissionResponse = z.infer<typeof jobSubmissionResponseSchema>;
export type JobListQuery = z.infer<typeof jobListQuerySchema>;
export type CorgiListQuery = z.infer<typeof corgiListQuerySchema>;
export type JobPageResponse = z.infer<typeof jobPageResponseSchema>;
export type CorgiPageResponse = z.infer<typeof corgiPageResponseSchema>;
export type JobDocument = z.infer<typeof jobDocumentSchema>;
export type JobDetail = z.infer<typeof jobDetailSchema>;
export type CorgiDocument = z.infer<typeof corgiDocumentSchema>;
export type CorgiDetail = z.infer<typeof corgiDetailSchema>;
