import { z } from 'zod';
import { EMBEDDING_DIMENSIONS } from '@corgi-ai/shared';
import {
  VOYAGE_EMBEDDINGS_URL,
  VOYAGE_MAX_BATCH_INPUTS,
  VOYAGE_MAX_BATCH_TOKENS,
  VOYAGE_MODEL,
  VOYAGE_TIMEOUT_MS
} from '@/constants.ts';
import { countTokens } from '@/indexing/tokens.ts';

export interface Embedder {
  embed(texts: string[]): Promise<number[][]>;
}

export type EmbeddingFailureKind =
  'unauthorized' | 'rate_limited' | 'rejected' | 'unavailable' | 'bad_response';

// The message is a fixed string per kind: it can end up in logs, and a provider body or a
// connection error can carry the key or a URL.
export class EmbeddingError extends Error {
  constructor(readonly kind: EmbeddingFailureKind) {
    super(`Embedding failed: ${kind}`);
  }
}

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

const responseSchema = z.object({
  data: z.array(z.object({ embedding: z.array(z.number()), index: z.number().int().nonnegative() }))
});

const failureForStatus = (status: number): EmbeddingFailureKind => {
  if (status === 401 || status === 403) return 'unauthorized';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'unavailable';
  return 'rejected';
};

function batches(texts: string[]): string[][] {
  const result: string[][] = [];
  let current: string[] = [];
  let tokens = 0;
  for (const text of texts) {
    const size = countTokens(text);
    if (
      current.length > 0 &&
      (current.length >= VOYAGE_MAX_BATCH_INPUTS || tokens + size > VOYAGE_MAX_BATCH_TOKENS)
    ) {
      result.push(current);
      current = [];
      tokens = 0;
    }
    current.push(text);
    tokens += size;
  }
  if (current.length > 0) result.push(current);
  return result;
}

export function createVoyageEmbedder(apiKey: string, fetchImpl: FetchLike = fetch): Embedder {
  async function embedBatch(input: string[]): Promise<number[][]> {
    let response: Response;
    try {
      response = await fetchImpl(VOYAGE_EMBEDDINGS_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          input,
          model: VOYAGE_MODEL,
          input_type: 'document',
          output_dimension: EMBEDDING_DIMENSIONS
        }),
        signal: AbortSignal.timeout(VOYAGE_TIMEOUT_MS)
      });
    } catch {
      throw new EmbeddingError('unavailable');
    }
    if (!response.ok) throw new EmbeddingError(failureForStatus(response.status));

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new EmbeddingError('bad_response');
    }
    const parsed = responseSchema.safeParse(body);
    if (!parsed.success || parsed.data.data.length !== input.length) {
      throw new EmbeddingError('bad_response');
    }
    // Ordering by index only means something if the indices are exactly 0..n-1.
    const ordered = parsed.data.data.toSorted((a, b) => a.index - b.index);
    if (ordered.some((item, position) => item.index !== position)) {
      throw new EmbeddingError('bad_response');
    }
    return ordered.map((item) => item.embedding);
  }

  return {
    async embed(texts) {
      const vectors: number[][] = [];
      for (const batch of batches(texts)) vectors.push(...(await embedBatch(batch)));
      return vectors;
    }
  };
}
