import { MemorySaver } from '@langchain/langgraph';
import { ChatAnthropic } from '@langchain/anthropic';
import { env } from '@/env.ts';
import { createCorgiGraph } from '@/graph.ts';

const model = new ChatAnthropic({
  model: env.ANTHROPIC_MODEL,
  apiKey: env.ANTHROPIC_API_KEY,
  maxTokens: 16000
});

export const graph = createCorgiGraph(model, new MemorySaver());
