import { z } from 'zod';
import {
  documentKindSchema,
  indexingJobOutcomeSchema,
  indexingJobStatusSchema,
  jobStatusSchema
} from '@corgi-ai/shared';

export const jobRowSchema = z.object({
  id: z.string(),
  name: z.string().nullable(),
  notes: z.string().nullable(),
  created_at: z.date(),
  updated_at: z.date()
});

export type JobRow = z.infer<typeof jobRowSchema>;

export const jobSummaryRowSchema = z.object({
  id: z.string(),
  name: z.string().nullable(),
  notes: z.string().nullable(),
  status: jobStatusSchema,
  document_count: z.number().int(),
  succeeded_count: z.number().int(),
  created_at: z.date(),
  updated_at: z.date()
});

export const jobDocumentRowSchema = z.object({
  document_id: z.string(),
  indexing_job_id: z.string(),
  filename: z.string(),
  mime_type: z.string(),
  byte_size: z.number().int(),
  hint: z.string().nullable(),
  title: z.string().nullable(),
  document_kind: documentKindSchema.nullable(),
  document_date: z.string().nullable(),
  submitted_at: z.date(),
  status: indexingJobStatusSchema,
  outcome: indexingJobOutcomeSchema.nullable(),
  reason: z.string().nullable(),
  corgi_id: z.string().nullable(),
  attempts: z.number().int()
});

export const jobNotesRowSchema = z.object({
  job_notes: z.string().nullable(),
  hint: z.string().nullable()
});

export const jobCountRowSchema = z.object({ total: z.number().int() });
