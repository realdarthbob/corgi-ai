import { AIMessage } from '@langchain/core/messages';
import type { GraphNode } from '@langchain/langgraph';
import type IndexingState from './state.ts';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';

export const parser = (_model: BaseChatModel): GraphNode<typeof IndexingState> => {
  return (_state) => {
    return {};
  };
};

export const embedder: GraphNode<typeof IndexingState> = (_state) => {
  return {};
};

export const acknowledge: GraphNode<typeof IndexingState> = (_state) => {
  return {
    messages: [
      new AIMessage(
        'I understood that you want to store this information, but storing documents is not available yet.'
      )
    ]
  };
};
