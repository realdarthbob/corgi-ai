import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EMBEDDING_DIMENSIONS,
  corgiListResponseSchema,
  type IndexingJobResult
} from '@corgi-ai/shared';
import { buildTestApp, seedSubmission, vectorOf } from '@/testing.ts';

type Ctx = Parameters<typeof buildTestApp>[0];

async function setup(t: Ctx) {
  const ctx = await buildTestApp(t);
  const finish = async (result: IndexingJobResult) => {
    const { indexingJobId } = await seedSubmission(ctx.services, { text: 'x' });
    await ctx.app.inject({ method: 'POST', url: `/api/v1/indexing-jobs/${indexingJobId}/claim` });
    await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/indexing-jobs/${indexingJobId}/result`,
      payload: result
    });
  };
  const list = async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/api/v1/corgis' });
    assert.equal(res.statusCode, 200);
    return corgiListResponseSchema.parse(res.json());
  };
  return { ...ctx, finish, list };
}

test('GET /corgis returns an empty list with 200 when nothing is stored', async (t) => {
  const { list } = await setup(t);
  assert.deepEqual(await list(), []);
});

test('GET /corgis lists every stored corgi with its details, ordered by name', async (t) => {
  const { finish, list } = await setup(t);
  const parsed = { markdown: 'x', title: null, documentKind: 'other' as const, documentDate: null };
  const chunks = [{ chunkIndex: 0, content: 'c', embedding: vectorOf(EMBEDDING_DIMENSIONS) }];
  await finish({
    kind: 'accepted',
    corgi: { name: 'Waffles', breed: null, birthDate: null, description: '' },
    parsed,
    chunks
  });
  await finish({
    kind: 'accepted',
    corgi: { name: 'Biscuit', breed: 'cardigan', birthDate: '2020-05-06', description: 'Loud' },
    parsed,
    chunks
  });

  const corgis = await list();

  assert.deepEqual(
    corgis.map(({ name, breed, birthDate, description }) => ({
      name,
      breed,
      birthDate,
      description
    })),
    [
      { name: 'Biscuit', breed: 'cardigan', birthDate: '2020-05-06', description: 'Loud' },
      { name: 'Waffles', breed: null, birthDate: null, description: '' }
    ]
  );
});

test('a rejected document leaves nothing in the list', async (t) => {
  const { finish, list } = await setup(t);
  await finish({ kind: 'rejected', reason: 'Not a corgi document' });
  assert.deepEqual(await list(), []);
});

test('a store failure is a generic 500 that leaks nothing', async (t) => {
  const { app } = await buildTestApp(t, {
    corgis: {
      list: () =>
        Promise.reject(new Error('password authentication failed for user "corgi" secret')),
      upsertProfile: () => Promise.reject(new Error('not used'))
    }
  });
  const res = await app.inject({ method: 'GET', url: '/api/v1/corgis' });
  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.json(), { error: 'Internal server error' });
  assert.doesNotMatch(res.body, /password|secret|corgi"/);
});
