import { END, START, StateGraph } from '@langchain/langgraph';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { IndexingDeps } from '@/indexing/process-job.ts';
import { IndexingState } from '@/subgraphs/indexing/state.ts';
import { hasJob, noDocument, processSubmittedJob, resolveJob } from '@/subgraphs/indexing/nodes.ts';

export const createIndexingGraph = (model: BaseChatModel, deps: IndexingDeps) =>
  new StateGraph(IndexingState)
    .addNode('resolveJob', resolveJob)
    .addNode('process', processSubmittedJob(model, deps))
    .addNode('noDocument', noDocument)
    .addEdge(START, 'resolveJob')
    .addConditionalEdges('resolveJob', hasJob, ['process', 'noDocument'])
    .addEdge('process', END)
    .addEdge('noDocument', END)
    .compile({ name: 'CorgiIndexingGraph' });
