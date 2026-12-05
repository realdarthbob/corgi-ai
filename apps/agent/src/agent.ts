import { MemorySaver } from '@langchain/langgraph';
import { createCorgiGraph } from '@/graph.ts';
import { indexingDeps, model } from '@/runtime.ts';

export const graph = createCorgiGraph(model, indexingDeps, new MemorySaver());
