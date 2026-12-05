import { ChatAnthropic } from '@langchain/anthropic';
import { PARSE_MAX_OUTPUT_TOKENS } from '@/constants.ts';
import { env } from '@/env.ts';
import { createVoyageEmbedder } from '@/indexing/embedder.ts';
import type { IndexingDeps } from '@/indexing/process-job.ts';
import { createHttpCorgiStore } from '@/indexing/store.ts';

export const model = new ChatAnthropic({
  model: env.ANTHROPIC_MODEL,
  apiKey: env.ANTHROPIC_API_KEY,
  maxTokens: PARSE_MAX_OUTPUT_TOKENS
});

export const indexingDeps: IndexingDeps = {
  store: createHttpCorgiStore(env.API_URL),
  embedder: createVoyageEmbedder(env.VOYAGE_API_KEY)
};
