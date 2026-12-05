import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apiErrorResponseSchema, documentSubmissionResponseSchema } from '@corgi-ai/shared';
import { buildTestApp, multipartBody } from '@/testing.ts';

type Ctx = Parameters<typeof buildTestApp>[0];

async function submit(t: Ctx, parts: Parameters<typeof multipartBody>[0]) {
  const ctx = await buildTestApp(t);
  const { payload, headers } = multipartBody(parts);
  const res = await ctx.app.inject({ method: 'POST', url: '/api/v1/documents', payload, headers });
  return { ...ctx, res };
}

test('POST /api/v1/documents returns the document and job ids', async (t) => {
  const { res } = await submit(t, [
    { name: 'notes', value: 'Biscuit, the corgi' },
    { name: 'file', value: 'Biscuit visited the vet.', filename: 'vet.txt', type: 'text/plain' }
  ]);

  assert.equal(res.statusCode, 201);
  documentSubmissionResponseSchema.parse(res.json());
});

test('Markdown sent as octet-stream is accepted; notes are optional', async (t) => {
  const { res } = await submit(t, [
    { name: 'file', value: '# Biscuit', filename: 'plan.md', type: 'application/octet-stream' }
  ]);

  assert.equal(res.statusCode, 201);
});

const SUPPORTED = [
  ['biscuit.pdf', 'application/pdf'],
  ['biscuit.png', 'image/png'],
  ['biscuit.jpg', 'image/jpeg'],
  ['biscuit.gif', 'image/gif'],
  ['biscuit.webp', 'image/webp'],
  ['biscuit.txt', 'text/plain'],
  ['biscuit.md', 'text/markdown']
] as const;

for (const [filename, type] of SUPPORTED) {
  test(`a ${type} file is accepted`, async (t) => {
    const bytes = Buffer.from([0x00, 0xff, 0x10, 0x80, 0x25, 0x50]);
    const { res } = await submit(t, [{ name: 'file', value: bytes, filename, type }]);

    assert.equal(res.statusCode, 201);
  });
}

test('an unsupported type is a 415 naming supported types', async (t) => {
  const { res } = await submit(t, [
    {
      name: 'file',
      value: 'x',
      filename: 'a.docx',
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    }
  ]);

  assert.equal(res.statusCode, 415);
  const { error } = apiErrorResponseSchema.parse(res.json());
  for (const [, type] of SUPPORTED) assert.ok(error.includes(type), `names ${type}`);
});

test('a file over 10 MB is a 413', async (t) => {
  const { res } = await submit(t, [
    {
      name: 'file',
      value: Buffer.alloc(10 * 1024 * 1024 + 1, 'a'),
      filename: 'big.txt',
      type: 'text/plain'
    }
  ]);

  assert.equal(res.statusCode, 413);
});

test('a request without a file part or without multipart is a 400', async (t) => {
  const missing = await submit(t, [{ name: 'notes', value: 'only notes' }]);
  assert.equal(missing.res.statusCode, 400);

  const { app } = await buildTestApp(t);
  const res = await app.inject({ method: 'POST', url: '/api/v1/documents', payload: { a: 1 } });
  assert.equal(res.statusCode, 400);
});

test('a storage failure is a generic 500 that leaks no connection string or stack', async (t) => {
  const { app } = await buildTestApp(t, {
    documents: {
      submit: () =>
        Promise.reject(new Error('connect ECONNREFUSED postgres://corgi:secret@db:5432/corgi_api'))
    }
  });
  const { payload, headers } = multipartBody([
    { name: 'file', value: 'hello', filename: 'a.txt', type: 'text/plain' }
  ]);

  const res = await app.inject({ method: 'POST', url: '/api/v1/documents', payload, headers });

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.json(), { error: 'Internal server error' });
  assert.doesNotMatch(res.body, /ECONNREFUSED|secret|postgres:|\bat /);
});

test('a submission whose job insert fails is a generic 500', async (t) => {
  const ctx = await buildTestApp(t);
  await ctx.client.exec(`
    create function fail_job() returns trigger language plpgsql as
      $$ begin raise exception 'forced failure postgres://corgi:secret@db/corgi_api'; end $$;
    create trigger fail_job before insert on indexing_jobs
      for each row execute function fail_job();
  `);
  const { payload, headers } = multipartBody([
    { name: 'file', value: 'hello', filename: 'a.txt', type: 'text/plain' }
  ]);

  const res = await ctx.app.inject({ method: 'POST', url: '/api/v1/documents', payload, headers });

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.json(), { error: 'Internal server error' });
  assert.doesNotMatch(res.body, /forced|secret|postgres:/);
});
