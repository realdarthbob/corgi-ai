import { StateSchema, MessagesValue } from '@langchain/langgraph';
import * as z from 'zod';

export const indexingStateSchema = z.object({
  documentPath: z.string().default(() => '')
});

// `messages` is the one key shared with the parent graph, which is what lets the subgraph read
// the conversation and append its reply. `documentPath` stays private to the subgraph.
const IndexingState = new StateSchema({
  messages: MessagesValue,
  ...indexingStateSchema.shape
});

export default IndexingState;
