import { z } from 'zod';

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

export const jobStatusSchema = z.enum(['pending', 'processing', 'succeeded', 'failed']);
export const jobOutcomeSchema = z.enum(['accepted', 'rejected']);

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

export const corgiListResponseSchema = z.array(corgiListItemSchema);

export const documentSubmissionResponseSchema = z.object({
  documentId: z.string().min(1),
  jobId: z.string().min(1)
});

export const indexingJobSchema = z.object({
  id: z.string().min(1),
  documentId: z.string().min(1),
  status: jobStatusSchema,
  outcome: jobOutcomeSchema.nullable(),
  reason: z.string().nullable(),
  corgiId: z.string().nullable(),
  attempts: z.number().int().nonnegative(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime()
});

export const jobListResponseSchema = z.array(indexingJobSchema);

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
  items: z.array(indexingJobSchema)
});

export const corgiPageResponseSchema = pageMetaSchema.extend({
  items: z.array(corgiListItemSchema)
});

export const jobDocumentSchema = z.object({
  filename: z.string(),
  mimeType: z.string(),
  byteSize: z.number().int().nonnegative(),
  title: z.string().nullable(),
  documentKind: documentKindSchema.nullable(),
  documentDate: z.iso.date().nullable(),
  notes: z.string().nullable(),
  submittedAt: z.iso.datetime()
});

export const jobDetailSchema = indexingJobSchema.extend({
  document: jobDocumentSchema,
  maxAttempts: z.number().int().positive()
});

export const corgiDetailSchema = corgiListItemSchema.extend({
  imageUrl: z.url({ protocol: /^https?$/ }).nullable()
});

export const apiErrorResponseSchema = z.object({ error: z.string() });

export const claimedJobSchema = z.object({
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

export const jobResultSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('accepted'),
    corgi: corgiProfileSchema,
    parsed: parsedDocumentSchema,
    chunks: z.array(documentChunkSchema).min(1)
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
export type JobStatus = z.infer<typeof jobStatusSchema>;
export type JobOutcome = z.infer<typeof jobOutcomeSchema>;
export type CorgiProfile = z.infer<typeof corgiProfileSchema>;
export type CorgiListItem = z.infer<typeof corgiListItemSchema>;
export type CorgiListResponse = z.infer<typeof corgiListResponseSchema>;
export type DocumentSubmissionResponse = z.infer<typeof documentSubmissionResponseSchema>;
export type IndexingJob = z.infer<typeof indexingJobSchema>;
export type JobListResponse = z.infer<typeof jobListResponseSchema>;
export type ApiErrorResponse = z.infer<typeof apiErrorResponseSchema>;
export type ClaimedJob = z.infer<typeof claimedJobSchema>;
export type DocumentChunk = z.infer<typeof documentChunkSchema>;
export type JobResult = z.infer<typeof jobResultSchema>;
export type ClassifierOutput = z.infer<typeof classifierOutputSchema>;
export type JobListQuery = z.infer<typeof jobListQuerySchema>;
export type CorgiListQuery = z.infer<typeof corgiListQuerySchema>;
export type JobPageResponse = z.infer<typeof jobPageResponseSchema>;
export type CorgiPageResponse = z.infer<typeof corgiPageResponseSchema>;
export type JobDocument = z.infer<typeof jobDocumentSchema>;
export type JobDetail = z.infer<typeof jobDetailSchema>;
export type CorgiDetail = z.infer<typeof corgiDetailSchema>;
