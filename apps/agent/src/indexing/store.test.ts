import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHttpCorgiStore, type FetchLike } from '@/indexing/store.ts';

const job = {
  id: 'j1',
  documentId: 'd1',
  status: 'pending',
  outcome: null,
  reason: null,
  corgiId: null,
  attempts: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z'
};
const claimed = {
  jobId: 'j1',
  documentId: 'd1',
  filename: 'a.txt',
  mimeType: 'text/plain',
  notes: null,
  contentBase64: Buffer.from('Biscuit is a corgi').toString('base64'),
  attempts: 1
};

const respond = (status: number, body?: unknown) => () =>
  Promise.resolve(new Response(body === undefined ? null : JSON.stringify(body), { status }));

const storeWith = (fetchImpl: FetchLike) => createHttpCorgiStore('http://api.test/', fetchImpl);

test('claimJob posts to the claim endpoint and parses the claimed job', async () => {
  const calls: { url: string; method?: string | undefined }[] = [];
  const store = storeWith((url, init) => {
    calls.push({ url, method: init?.method });
    return respond(200, claimed)();
  });
  const result = await store.claimJob('j1');
  assert.deepEqual(calls, [{ url: 'http://api.test/api/v1/jobs/j1/claim', method: 'POST' }]);
  assert.deepEqual(result, { ok: true, value: claimed });
});

test('listPendingJobs queries pending jobs', async () => {
  let called = '';
  const store = storeWith((url) => {
    called = url;
    return respond(200, [job])();
  });
  const result = await store.listPendingJobs();
  assert.equal(called, 'http://api.test/api/v1/jobs?status=pending');
  assert.ok(result.ok && result.value.length === 1);
});

test('a 409 on claim is a conflict, not an error', async () => {
  const result = await storeWith(respond(409, { error: 'x' })).claimJob('j1');
  assert.deepEqual(result, { ok: false, failure: 'conflict' });
});

test('a 404 is not_found', async () => {
  const result = await storeWith(respond(404)).getJob('nope');
  assert.deepEqual(result, { ok: false, failure: 'not_found' });
});

test('a 500 is unavailable', async () => {
  const result = await storeWith(respond(500, { error: 'boom' })).claimJob('j1');
  assert.deepEqual(result, { ok: false, failure: 'unavailable' });
});

test('a connection failure is unavailable and does not throw', async () => {
  const result = await storeWith(() => Promise.reject(new TypeError('fetch failed'))).claimJob('j');
  assert.deepEqual(result, { ok: false, failure: 'unavailable' });
});

test('a body that does not match the shared schema is unavailable', async () => {
  const result = await storeWith(respond(200, { nope: true })).claimJob('j1');
  assert.deepEqual(result, { ok: false, failure: 'unavailable' });
});

test('recordResult posts the result as JSON', async () => {
  let sent: { body?: unknown; type?: string | null } = {};
  const store = storeWith((_url, init) => {
    sent = {
      body: init?.body,
      type: new Headers(init?.headers).get('content-type')
    };
    return respond(200, job)();
  });
  const result = await store.recordResult('j1', { kind: 'rejected', reason: 'Not a corgi' });
  assert.deepEqual(result, { ok: true, value: job });
  assert.equal(sent.type, 'application/json');
  assert.equal(sent.body, JSON.stringify({ kind: 'rejected', reason: 'Not a corgi' }));
});

test('a request the store never answers is aborted and reported unavailable', async () => {
  let signal: AbortSignal | null | undefined;
  const store = createHttpCorgiStore(
    'http://api.test/',
    (_url, init) => {
      signal = init?.signal;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new Error('aborted'));
        });
      });
    },
    20
  );
  assert.deepEqual(await store.getJob('j1'), { ok: false, failure: 'unavailable' });
  assert.equal(signal?.aborted, true);
});
