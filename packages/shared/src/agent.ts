import { z } from 'zod';
import { indexingJobOutcomeSchema } from './corgi.ts';

export const CORGI_ASSISTANT_ID = 'corgi';

// The human-message field that carries a submitted job's id (`additional_kwargs`), so
// the web app and the agent agree on it without importing each other.
export const CORGI_JOB_ID_KEY = 'jobId';

export const corgiIntentSchema = z.enum(['indexing', 'search']);

export const indexingResultSchema = z.object({
  jobId: z.string().min(1),
  indexingJobId: z.string().min(1),
  status: z.enum(['succeeded', 'failed']),
  outcome: indexingJobOutcomeSchema.optional(),
  corgiId: z.string().min(1).optional(),
  reason: z.string().optional()
});

export const corgiAgentStateSchema = z.object({
  intent: corgiIntentSchema.optional(),
  indexingResults: z.array(indexingResultSchema).optional()
});

export type CorgiIntent = z.infer<typeof corgiIntentSchema>;
export type IndexingResult = z.infer<typeof indexingResultSchema>;
export type CorgiAgentState = z.infer<typeof corgiAgentStateSchema>;
