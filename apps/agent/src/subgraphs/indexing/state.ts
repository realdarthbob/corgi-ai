import { StateSchema, MessagesValue } from '@langchain/langgraph';
import { z } from 'zod';
import { indexingResultSchema } from '@corgi-ai/shared';

export const indexingStateSchema = z.object({
  jobId: z.string().optional()
});

export const IndexingState = new StateSchema({
  messages: MessagesValue,
  indexingResult: indexingResultSchema.optional(),
  ...indexingStateSchema.shape
});
