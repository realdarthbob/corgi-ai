import { z } from 'zod';
import { indexingJobOutcomeSchema, indexingJobStatusSchema } from '@corgi-ai/shared';

export const indexingJobRowSchema = z.object({
  id: z.string(),
  job_id: z.string(),
  position: z.number().int(),
  document_id: z.string(),
  status: indexingJobStatusSchema,
  outcome: indexingJobOutcomeSchema.nullable(),
  reason: z.string().nullable(),
  corgi_id: z.string().nullable(),
  attempts: z.number().int(),
  claimed_at: z.date().nullable(),
  lease_expires_at: z.date().nullable(),
  created_at: z.date(),
  updated_at: z.date()
});

export type IndexingJobRow = z.infer<typeof indexingJobRowSchema>;
