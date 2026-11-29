import { END, START, StateGraph } from '@langchain/langgraph';

import IndexingState from './state.ts';
import { acknowledge, embedder, parser } from './nodes.ts';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';

export const createIndexingGraph = (model: BaseChatModel) =>
  new StateGraph(IndexingState)
    .addNode('parser', parser(model))
    .addNode('embedder', embedder)
    .addEdge(START, 'parser')
    .addEdge('parser', 'embedder')
    .addNode('acknowledge', acknowledge)
    .addEdge('embedder', 'acknowledge')
    .addEdge('acknowledge', END)
    .compile({ name: 'CorgiIndexingGraph' });

export default createIndexingGraph;
