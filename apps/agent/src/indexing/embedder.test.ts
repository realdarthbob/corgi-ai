import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EMBEDDING_DIMENSIONS } from '@corgi-ai/shared';
import { VOYAGE_MAX_BATCH_INPUTS } from '@/constants.ts';
import { createVoyageEmbedder, EmbeddingError, type FetchLike } from '@/indexing/embedder.ts';

const bodyText = (init?: RequestInit) => (typeof init?.body === 'string' ? init.body : '');

const vector = (seed: number) => Array.from({ length: EMBEDDING_DIMENSIONS }, () => seed);

const voyageOk: FetchLike = (_url, init) => {
  const { input } = JSON.parse(bodyText(init)) as { input: string[] };
  const data = input.map((_, index) => ({ index, embedding: vector(index) })).reverse();
  return Promise.resolve(new Response(JSON.stringify({ data, usage: { total_tokens: 1 } })));
};

const failing =
  (status: number): FetchLike =>
  () =>
    Promise.resolve(new Response('secret-body', { status }));

const kindOf = async (fetchImpl: FetchLike) => {
  try {
    await createVoyageEmbedder('pa-key', fetchImpl).embed(['a']);
  } catch (err) {
    assert.ok(err instanceof EmbeddingError);
    assert.doesNotMatch(err.message, /pa-key|secret-body/);
    return err.kind;
  }
  return undefined;
};

const kindOfTwo = async (fetchImpl: FetchLike) => {
  try {
    await createVoyageEmbedder('pa-key', fetchImpl).embed(['a', 'b']);
  } catch (err) {
    assert.ok(err instanceof EmbeddingError);
    return err.kind;
  }
  return undefined;
};

test('embeds with the document input type and returns vectors in input order', async () => {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const embedder = createVoyageEmbedder('pa-key', (url, init) => {
    calls.push({ url, init });
    return voyageOk(url, init);
  });
  const vectors = await embedder.embed(['a', 'b', 'c']);
  assert.deepEqual(
    vectors.map((v) => v[0]),
    [0, 1, 2]
  );
  assert.equal(calls[0]?.url, 'https://api.voyageai.com/v1/embeddings');
  assert.equal(new Headers(calls[0].init?.headers).get('authorization'), 'Bearer pa-key');
  assert.deepEqual(JSON.parse(bodyText(calls[0].init)), {
    input: ['a', 'b', 'c'],
    model: 'voyage-4',
    input_type: 'document',
    output_dimension: 1024
  });
});

test('more inputs than one request allows are sent in several requests', async () => {
  let requests = 0;
  const embedder = createVoyageEmbedder('pa-key', (url, init) => {
    requests += 1;
    return voyageOk(url, init);
  });
  const vectors = await embedder.embed(
    Array.from({ length: VOYAGE_MAX_BATCH_INPUTS + 1 }, () => 'x')
  );
  assert.equal(vectors.length, VOYAGE_MAX_BATCH_INPUTS + 1);
  assert.equal(requests, 2);
});

test('no texts makes no request', async () => {
  const embedder = createVoyageEmbedder('pa-key', () => Promise.reject(new Error('called')));
  assert.deepEqual(await embedder.embed([]), []);
});

test('a 401 is unauthorized, a 429 rate limited, a 500 unavailable, a 400 rejected', async () => {
  assert.equal(await kindOf(failing(401)), 'unauthorized');
  assert.equal(await kindOf(failing(429)), 'rate_limited');
  assert.equal(await kindOf(failing(500)), 'unavailable');
  assert.equal(await kindOf(failing(400)), 'rejected');
});

test('a connection failure is unavailable and does not leak its message', async () => {
  assert.equal(await kindOf(() => Promise.reject(new Error('ECONNREFUSED pa-key'))), 'unavailable');
});

test('a malformed or short response is a bad response', async () => {
  assert.equal(await kindOf(() => Promise.resolve(new Response('not json'))), 'bad_response');
  assert.equal(
    await kindOf(() => Promise.resolve(new Response(JSON.stringify({ data: [] })))),
    'bad_response'
  );
});

const withIndices =
  (...indices: number[]): FetchLike =>
  () =>
    Promise.resolve(
      new Response(
        JSON.stringify({ data: indices.map((index) => ({ index, embedding: vector(index) })) })
      )
    );

test('indices that are not exactly 0..n-1 are refused', async () => {
  assert.equal(await kindOfTwo(withIndices(0, 0)), 'bad_response');
  assert.equal(await kindOfTwo(withIndices(1, 2)), 'bad_response');
  assert.equal(await kindOfTwo(withIndices(1, 0)), undefined);
});
