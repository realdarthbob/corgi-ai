import { z } from 'zod';

export const CORGI_ASSISTANT_ID = 'corgi';

export const corgiIntentSchema = z.enum(['indexing', 'search']);

export const corgiAgentStateSchema = z.object({
  intent: corgiIntentSchema.optional()
});

export type CorgiIntent = z.infer<typeof corgiIntentSchema>;
export type CorgiAgentState = z.infer<typeof corgiAgentStateSchema>;
