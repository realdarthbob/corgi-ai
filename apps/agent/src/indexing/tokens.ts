import { getEncoding } from 'js-tiktoken';

// An approximation of the embedding model's own tokenizer, which is not available in JS. The
// budgets that use it leave a margin for the difference.
const encoding = getEncoding('cl100k_base');

export const countTokens = (text: string): number => encoding.encode(text).length;
