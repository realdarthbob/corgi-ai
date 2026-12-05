import { z } from 'zod';
import { jobOutcomeSchema, jobStatusSchema } from '@corgi-ai/shared';

export const indexingJobRowSchema = z.object({
  id: z.string(),
  document_id: z.string(),
  status: jobStatusSchema,
  outcome: jobOutcomeSchema.nullable(),
  reason: z.string().nullable(),
  corgi_id: z.string().nullable(),
  attempts: z.number().int(),
  claimed_at: z.date().nullable(),
  lease_expires_at: z.date().nullable(),
  created_at: z.date(),
  updated_at: z.date()
});

export type IndexingJobRow = z.infer<typeof indexingJobRowSchema>;
