import { tool, type StructuredToolInterface } from '@langchain/core/tools';
import * as z from 'zod';

// INDEXING
const IndexingToolSchema = z.object({
  fileUrl: z.string().describe('URL, local path, or storage ID of the uploaded Corgi document'),
  additionalInformation: z
    .object({
      name: z.string().describe("The dog's name"),
      description: z.string().describe('Details or traits about the dog'),
      age: z.number().describe("The dog's age in years")
    })
    .optional()
    .describe('Structured metadata about the dog, if provided'),
  freePrompt: z.string().optional().describe('Any extra user instructions or notes for indexing')
});

const indexing = tool(
  (params) => {
    return Promise.resolve(JSON.stringify(params));
  },
  {
    name: 'indexing',
    description: `
  The Indexing tool is reponsible to execute indexing pipeline, when required to upload document related to Corgis.
  This tool executes in case when user wants to:
  - Upload dog document for classification and storing
  - Saving new information about dog
  - Updating information of the current dog
  `,
    schema: IndexingToolSchema
  }
);

// SEARCHING

const tools: StructuredToolInterface[] = [indexing];

export default tools;
