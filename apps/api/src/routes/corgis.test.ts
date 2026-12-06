import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EMBEDDING_DIMENSIONS,
  CorgiImages,
  corgiDetailSchema,
  corgiPageResponseSchema,
  type IndexingJobResult
} from '@corgi-ai/shared';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import Fastify from 'fastify';
import { initApi } from '@/api.ts';
import { LocalImageStore } from '@/storage/image-store.ts';
import { buildTestApp, createTestServices, seedSubmission, vectorOf } from '@/testing.ts';

type Ctx = Parameters<typeof buildTestApp>[0];

async function setup(t: Ctx) {
  const ctx = await buildTestApp(t);
  const finish = async (result: IndexingJobResult) => {
    const { indexingJobId, documentId } = await seedSubmission(ctx.services, { text: 'x' });
    await ctx.app.inject({ method: 'POST', url: `/api/v1/indexing-jobs/${indexingJobId}/claim` });
    await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/indexing-jobs/${indexingJobId}/result`,
      payload: result
    });
    return documentId;
  };
  const list = async (query = '') => {
    const res = await ctx.app.inject({ method: 'GET', url: `/api/v1/corgis${query}` });
    assert.equal(res.statusCode, 200);
    return corgiPageResponseSchema.parse(res.json());
  };
  const add = (name: string, description = '', createdAt = '2026-01-01T00:00:00.000Z') =>
    finish({
      kind: 'accepted',
      corgi: { name, breed: null, birthDate: null, description },
      parsed,
      chunks
    }).then(() =>
      ctx.client.query('UPDATE corgis SET created_at = $1 WHERE normalized_name = $2', [
        createdAt,
        name.toLowerCase()
      ])
    );
  return { ...ctx, finish, list, add };
}

const parsed = { markdown: 'x', title: null, documentKind: 'other' as const, documentDate: null };
const chunks = [{ chunkIndex: 0, content: 'c', embedding: vectorOf(EMBEDDING_DIMENSIONS) }];

test('GET /api/v1/corgis returns an empty page with 200 when nothing is stored', async (t) => {
  const { list } = await setup(t);
  assert.deepEqual(await list(), { items: [], total: 0, page: 1, pageSize: 20 });
});

test('GET /api/v1/corgis lists newest first with id as the tie-break', async (t) => {
  const { add, list } = await setup(t);
  await add('Old', '', '2026-01-01T00:00:00.000Z');
  await add('New', '', '2026-03-01T00:00:00.000Z');
  await add('TieA', '', '2026-02-01T00:00:00.000Z');
  await add('TieB', '', '2026-02-01T00:00:00.000Z');

  const { items } = await list();

  const tied = items.slice(1, 3);
  assert.equal(items[0]?.name, 'New');
  assert.equal(items[3]?.name, 'Old');
  assert.deepEqual(tied.map((item) => item.name).sort(), ['TieA', 'TieB']);
  assert.ok((tied[0]?.id ?? '') > (tied[1]?.id ?? ''));
});

test('GET /api/v1/corgis pages with a total', async (t) => {
  const { add, list } = await setup(t);
  await add('A', '', '2026-01-01T00:00:00.000Z');
  await add('B', '', '2026-01-02T00:00:00.000Z');
  await add('C', '', '2026-01-03T00:00:00.000Z');

  const second = await list('?page=2&pageSize=2');

  assert.equal(second.total, 3);
  assert.equal(second.page, 2);
  assert.equal(second.pageSize, 2);
  assert.deepEqual(
    second.items.map((item) => item.name),
    ['A']
  );
});

test('GET /api/v1/corgis searches name and description case-insensitively', async (t) => {
  const { add, list } = await setup(t);
  await add('Biscuit', 'Loud', '2026-01-01T00:00:00.000Z');
  await add('Waffles', 'Loves a BISCUIT treat', '2026-01-02T00:00:00.000Z');
  await add('Pickle', 'Quiet', '2026-01-03T00:00:00.000Z');

  const found = await list('?q=bIsCuIt');

  assert.equal(found.total, 2);
  assert.deepEqual(
    found.items.map((item) => item.name),
    ['Waffles', 'Biscuit']
  );
});

test('GET /api/v1/corgis matches % and _ literally', async (t) => {
  const { add, list } = await setup(t);
  await add('Half', '100% fluff', '2026-01-01T00:00:00.000Z');
  await add('Under', 'a_b', '2026-01-02T00:00:00.000Z');
  await add('Plain', 'axb and plain', '2026-01-03T00:00:00.000Z');

  assert.deepEqual(
    (await list('?q=%25')).items.map((item) => item.name),
    ['Half']
  );
  assert.deepEqual(
    (await list('?q=a_b')).items.map((item) => item.name),
    ['Under']
  );
});

test('GET /api/v1/corgis returns 400 for an invalid query', async (t) => {
  const { app } = await setup(t);
  for (const query of ['?page=0', '?pageSize=101', '?q=%20']) {
    const res = await app.inject({ method: 'GET', url: `/api/v1/corgis${query}` });
    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.json(), { error: 'Invalid query' });
  }
});

const photoOf = (text: string) => ({
  mimeType: 'image/jpeg' as const,
  contentBase64: Buffer.from(text).toString('base64')
});

const acceptedWith = (
  photo?: ReturnType<typeof photoOf>
): Extract<IndexingJobResult, { kind: 'accepted' }> => ({
  kind: 'accepted',
  corgi: { name: 'Biscuit', breed: null, birthDate: null, description: '' },
  parsed,
  chunks,
  ...(photo ? { photo } : {})
});

const getImage = async (ctx: Awaited<ReturnType<typeof setup>>) => {
  const [corgi] = (await ctx.list()).items;
  assert.ok(corgi);
  return ctx.app.inject({ method: 'GET', url: `/api/v1/corgis/${corgi.id}/image` });
};

test('GET /api/v1/corgis/:id/image serves the photo of an accepted result', async (t) => {
  const ctx = await setup(t);
  await ctx.finish(acceptedWith(photoOf('first photo')));

  const res = await getImage(ctx);

  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['content-type'], 'image/jpeg');
  assert.equal(res.headers['cache-control'], 'no-cache');
  assert.equal(res.body, 'first photo');
});

test('GET /api/v1/corgis/:id/image serves the newer photo after a second accepted result', async (t) => {
  const ctx = await setup(t);
  await ctx.finish(acceptedWith(photoOf('first photo')));
  await ctx.finish(acceptedWith(photoOf('second photo')));

  assert.equal((await getImage(ctx)).body, 'second photo');
});

test('GET /api/v1/corgis/:id/image keeps the photo when a later result has none', async (t) => {
  const ctx = await setup(t);
  await ctx.finish(acceptedWith(photoOf('first photo')));
  await ctx.finish(acceptedWith());

  assert.equal((await getImage(ctx)).body, 'first photo');
});

test('GET /api/v1/corgis/:id/image returns 404 for a corgi without a photo', async (t) => {
  const ctx = await setup(t);
  await ctx.finish(acceptedWith());

  const res = await getImage(ctx);

  assert.equal(res.statusCode, 404);
  assert.deepEqual(res.json(), { error: 'Image not found' });
  assert.doesNotMatch(res.body, /corgi-images|\//);
});

test('GET /api/v1/corgis/:id/image returns 404 for an unknown or invalid id', async (t) => {
  const { app } = await setup(t);
  for (const id of ['2c9c0f5e-6c1f-4f0e-9d53-0f6f1d0d9a11', 'not-a-uuid']) {
    const res = await app.inject({ method: 'GET', url: `/api/v1/corgis/${id}/image` });
    assert.equal(res.statusCode, 404);
    assert.deepEqual(res.json(), { error: 'Image not found' });
  }
});

const getDetail = (ctx: Awaited<ReturnType<typeof setup>>, id: string) =>
  ctx.app.inject({ method: 'GET', url: `/api/v1/corgis/${id}` });

const firstCorgiId = async (ctx: Awaited<ReturnType<typeof setup>>) => {
  const [corgi] = (await ctx.list()).items;
  assert.ok(corgi);
  return corgi.id;
};

test('GET /api/v1/corgis/:id returns the profile with its accepted documents newest first', async (t) => {
  const ctx = await setup(t);
  const older = await ctx.finish({
    ...acceptedWith(),
    parsed: { ...parsed, title: 'Older', documentKind: 'vet_record', documentDate: '2025-02-03' }
  });
  const newer = await ctx.finish({ ...acceptedWith(), parsed: { ...parsed, title: 'Newer' } });
  await ctx.client.query('UPDATE documents SET submitted_at = $1 WHERE id = $2', [
    '2026-01-01T00:00:00.000Z',
    older
  ]);
  await ctx.client.query('UPDATE documents SET submitted_at = $1 WHERE id = $2', [
    '2026-02-01T00:00:00.000Z',
    newer
  ]);

  const res = await getDetail(ctx, await firstCorgiId(ctx));

  assert.equal(res.statusCode, 200);
  const detail = corgiDetailSchema.parse(res.json());
  assert.equal(detail.name, 'Biscuit');
  assert.deepEqual(
    detail.documents.map(({ documentId, title, documentKind, documentDate, mimeType }) => ({
      documentId,
      title,
      documentKind,
      documentDate,
      mimeType
    })),
    [
      {
        documentId: newer,
        title: 'Newer',
        documentKind: 'other',
        documentDate: null,
        mimeType: 'text/plain'
      },
      {
        documentId: older,
        title: 'Older',
        documentKind: 'vet_record',
        documentDate: '2025-02-03',
        mimeType: 'text/plain'
      }
    ]
  );
});

test('GET /api/v1/corgis/:id leaves out rejected and failed documents', async (t) => {
  const ctx = await setup(t);
  const accepted = await ctx.finish(acceptedWith());
  await ctx.finish({ kind: 'rejected', reason: 'Not a corgi document' });
  await ctx.finish({ kind: 'failed', reason: 'Voyage down' });

  const res = await getDetail(ctx, await firstCorgiId(ctx));

  assert.deepEqual(
    corgiDetailSchema.parse(res.json()).documents.map((d) => d.documentId),
    [accepted]
  );
});

test('GET /api/v1/corgis/:id gives the image path only when the corgi has a photo', async (t) => {
  const ctx = await setup(t);
  await ctx.finish(acceptedWith());
  const id = await firstCorgiId(ctx);
  assert.equal(corgiDetailSchema.parse((await getDetail(ctx, id)).json()).imageUrl, null);

  await ctx.finish(acceptedWith(photoOf('photo')));

  assert.equal(
    corgiDetailSchema.parse((await getDetail(ctx, id)).json()).imageUrl,
    CorgiImages.path(id)
  );
});

test('GET /api/v1/corgis/:id answers an upper-case id with the stored id and its image path', async (t) => {
  const ctx = await setup(t);
  await ctx.finish(acceptedWith(photoOf('photo')));
  const id = await firstCorgiId(ctx);

  const res = await getDetail(ctx, id.toUpperCase());

  assert.equal(res.statusCode, 200);
  const detail = corgiDetailSchema.parse(res.json());
  assert.equal(detail.id, id);
  assert.equal(detail.imageUrl, CorgiImages.path(id));
});

test('GET /api/v1/corgis/:id returns 404 for an unknown or invalid id', async (t) => {
  const ctx = await setup(t);
  for (const id of ['2c9c0f5e-6c1f-4f0e-9d53-0f6f1d0d9a11', 'not-a-uuid']) {
    const res = await getDetail(ctx, id);
    assert.equal(res.statusCode, 404);
    assert.deepEqual(res.json(), { error: 'Corgi not found' });
  }
});

test('a rejected document leaves nothing in the list', async (t) => {
  const { finish, list } = await setup(t);
  await finish({ kind: 'rejected', reason: 'Not a corgi document' });
  assert.deepEqual((await list()).items, []);
});

test('a store failure is a generic 500 that leaks nothing', async (t) => {
  const { app } = await buildTestApp(t, {
    corgis: {
      list: () =>
        Promise.reject(new Error('password authentication failed for user "corgi" secret')),
      get: () => Promise.reject(new Error('not used')),
      image: () => Promise.reject(new Error('not used')),
      upsertProfile: () => Promise.reject(new Error('not used'))
    }
  });
  const res = await app.inject({ method: 'GET', url: '/api/v1/corgis' });
  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.json(), { error: 'Internal server error' });
  assert.doesNotMatch(res.body, /password|secret|corgi"/);
});

test('GET /api/v1/corgis/:id lists every enriching document, not a page of them', async (t) => {
  const ctx = await setup(t);
  const count = 120;
  for (let i = 0; i < count; i++) await ctx.finish(acceptedWith());

  const res = await getDetail(ctx, await firstCorgiId(ctx));

  assert.equal(corgiDetailSchema.parse(res.json()).documents.length, count);
});

test('a photo is written under the configured directory and served again by a restarted API over the same directory', async (t) => {
  const ctx = await buildTestApp(t);
  const dir = await mkdtemp(`${tmpdir()}/corgi-photos-`);
  t.after(() => rm(dir, { recursive: true, force: true }));
  const boot = async () => {
    const app = Fastify();
    await initApi(app, {
      database: { ping: () => Promise.resolve() },
      ...createTestServices(ctx.client, new LocalImageStore(dir))
    });
    t.after(() => app.close());
    return app;
  };
  const first = await boot();
  const { indexingJobId } = await seedSubmission(ctx.services, { text: 'x' });
  await first.inject({ method: 'POST', url: `/api/v1/indexing-jobs/${indexingJobId}/claim` });
  await first.inject({
    method: 'POST',
    url: `/api/v1/indexing-jobs/${indexingJobId}/result`,
    payload: acceptedWith(photoOf('kept photo'))
  });
  assert.equal((await readdir(dir)).length, 1);
  const [corgi] = corgiPageResponseSchema.parse(
    (await first.inject({ method: 'GET', url: '/api/v1/corgis' })).json()
  ).items;
  assert.ok(corgi);
  await first.close();

  const restarted = await boot();
  const res = await restarted.inject({ method: 'GET', url: `/api/v1/corgis/${corgi.id}/image` });

  assert.equal(res.statusCode, 200);
  assert.equal(res.body, 'kept photo');
});
