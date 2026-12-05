import {
  END,
  StateGraph,
  StateSchema,
  MessagesValue,
  START,
  type BaseCheckpointSaver,
  type ConditionalEdgeRouter,
  type GraphNode
} from '@langchain/langgraph';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { AIMessage, SystemMessage } from '@langchain/core/messages';
import { z } from 'zod';
import { corgiAgentStateSchema, corgiIntentSchema } from '@corgi-ai/shared';
import type { IndexingDeps } from '@/indexing/process-job.ts';
import { createIndexingGraph } from '@/subgraphs/indexing/index.ts';
import { NOSTREAM_TAG, ROUTER } from '@/constants.ts';
import { ROUTER_PROMPT } from '@/prompts/router.ts';

export const CorgiState = new StateSchema({
  messages: MessagesValue,
  ...corgiAgentStateSchema.shape
});

export type NodeNames = 'router' | 'indexing' | 'search' | 'fallback';

const routerSchema = z.object({ intent: corgiIntentSchema });

const router = (model: BaseChatModel): GraphNode<typeof CorgiState> => {
  // Untagged, the intent JSON would stream to the client as the start of the assistant's reply.
  const classifier = model
    .withStructuredOutput(routerSchema, { method: 'jsonSchema' })
    .withConfig({ tags: [NOSTREAM_TAG] });

  return async (state) => {
    const classified = routerSchema.safeParse(
      await classifier.invoke([new SystemMessage(ROUTER_PROMPT), ...state.messages])
    );

    // `intent` is checkpointed, so an unroutable answer must overwrite the previous turn's value
    // with undefined; omitting the key would leave it to decide the route again.
    return { intent: classified.success ? classified.data.intent : undefined };
  };
};

export const notUnderstood = () => ({
  messages: [new AIMessage('Sorry, I did not understand that request.')]
});

export const routingDecision: ConditionalEdgeRouter<{
  InputSchema: typeof CorgiState;
  Nodes: Exclude<NodeNames, 'router'>;
}> = (state) => {
  switch (state.intent) {
    case ROUTER.INDEXING:
      return 'indexing';
    case ROUTER.SEARCH:
      return 'search';
    default:
      return 'fallback';
  }
};

export const createCorgiGraph = (
  model: BaseChatModel,
  indexing: IndexingDeps,
  checkpointer?: BaseCheckpointSaver
) =>
  new StateGraph(CorgiState)
    .addNode('router', router(model))
    .addNode('indexing', createIndexingGraph(model, indexing))
    .addNode('search', () => {
      return { messages: [new AIMessage('Unfortunately search logic is not implemented yet.')] };
    })
    .addNode('fallback', notUnderstood)
    .addEdge(START, 'router')
    .addConditionalEdges('router', routingDecision, ['indexing', 'search', 'fallback'])
    .addEdge('indexing', END)
    .addEdge('search', END)
    .addEdge('fallback', END)
    .compile({
      name: 'Corgi AI',
      description: 'AI Assistant for Corgi Management',
      ...(checkpointer && { checkpointer })
    });
