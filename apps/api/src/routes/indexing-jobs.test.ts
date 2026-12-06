import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EMBEDDING_DIMENSIONS,
  MAX_FILE_BYTES,
  apiErrorResponseSchema,
  claimedIndexingJobSchema,
  corgiPageResponseSchema,
  jobDetailSchema,
  jobSubmissionResponseSchema,
  indexingJobSchema,
  indexingJobListResponseSchema,
  type IndexingJobResult
} from '@corgi-ai/shared';
import { buildTestApp, multipartBody, seedSubmission, vectorOf } from '@/testing.ts';

type Ctx = Parameters<typeof buildTestApp>[0];

async function setup(t: Ctx) {
  const ctx = await buildTestApp(t);
  const submit = (text = 'Biscuit is a Pembroke corgi.', notes: string | null = null) =>
    seedSubmission(ctx.services, { text, notes });
  const post = (url: string, payload?: object) =>
    ctx.app.inject(
      payload === undefined ? { method: 'POST', url } : { method: 'POST', url, payload }
    );
  const claim = (id: string) => post(`/api/v1/indexing-jobs/${id}/claim`);
  const expireLease = (id: string) =>
    ctx.client.query(
      "UPDATE indexing_jobs SET lease_expires_at = now() - interval '1 minute' WHERE id = $1",
      [id]
    );
  return { ...ctx, submit, post, claim, expireLease };
}

const parsed = {
  markdown: '# Biscuit\n\nVaccinated in March.',
  title: 'Biscuit vet record',
  documentKind: 'vaccination' as const,
  documentDate: '2024-03-01'
};

const accepted = (
  name = 'Biscuit',
  overrides: Partial<Extract<IndexingJobResult, { kind: 'accepted' }>['corgi']> = {}
): IndexingJobResult => ({
  kind: 'accepted',
  corgi: {
    name,
    breed: 'pembroke',
    birthDate: '2022-03-04',
    description: 'Friendly',
    ...overrides
  },
  parsed,
  chunks: [
    { chunkIndex: 0, content: 'first', embedding: vectorOf(EMBEDDING_DIMENSIONS) },
    { chunkIndex: 1, content: 'second', embedding: vectorOf(EMBEDDING_DIMENSIONS, 0.25) }
  ]
});

const listCorgis = async (ctx: Awaited<ReturnType<typeof setup>>) =>
  corgiPageResponseSchema.parse(
    (await ctx.app.inject({ method: 'GET', url: '/api/v1/corgis' })).json()
  ).items;

test('GET /jobs/:id reports an unfinished job without an outcome', async (t) => {
  const ctx = await setup(t);
  const { indexingJobId, documentId } = await ctx.submit();

  const res = await ctx.app.inject({
    method: 'GET',
    url: `/api/v1/indexing-jobs/${indexingJobId}`
  });

  assert.equal(res.statusCode, 200);
  const job = indexingJobSchema.parse(res.json());
  assert.deepEqual(
    {
      status: job.status,
      outcome: job.outcome,
      reason: job.reason,
      corgiId: job.corgiId,
      attempts: job.attempts,
      documentId: job.documentId
    },
    { status: 'pending', outcome: null, reason: null, corgiId: null, attempts: 0, documentId }
  );
});

test('GET /jobs/:id reports accepted, rejected and failed jobs', async (t) => {
  const ctx = await setup(t);
  const get = async (id: string) =>
    indexingJobSchema.parse(
      (await ctx.app.inject({ method: 'GET', url: `/api/v1/indexing-jobs/${id}` })).json()
    );

  const a = await ctx.submit();
  await ctx.claim(a.indexingJobId);
  await ctx.post(`/api/v1/indexing-jobs/${a.indexingJobId}/result`, accepted());
  const acceptedJob = await get(a.indexingJobId);
  assert.equal(acceptedJob.status, 'succeeded');
  assert.equal(acceptedJob.outcome, 'accepted');
  assert.ok(acceptedJob.corgiId);

  const r = await ctx.submit();
  await ctx.claim(r.indexingJobId);
  await ctx.post(`/api/v1/indexing-jobs/${r.indexingJobId}/result`, {
    kind: 'rejected',
    reason: 'It is an invoice.'
  });
  const rejectedJob = await get(r.indexingJobId);
  assert.deepEqual(
    [rejectedJob.status, rejectedJob.outcome, rejectedJob.reason, rejectedJob.corgiId],
    ['succeeded', 'rejected', 'It is an invoice.', null]
  );

  const f = await ctx.submit();
  await ctx.claim(f.indexingJobId);
  await ctx.post(`/api/v1/indexing-jobs/${f.indexingJobId}/result`, {
    kind: 'failed',
    reason: 'Embedder down'
  });
  const failedJob = await get(f.indexingJobId);
  assert.deepEqual(
    [failedJob.status, failedJob.outcome, failedJob.reason, failedJob.attempts],
    ['failed', null, 'Embedder down', 1]
  );
});

test('GET /jobs/:id is 404 for an unknown or malformed id', async (t) => {
  const { app } = await setup(t);
  for (const id of ['00000000-0000-4000-8000-000000000000', 'not-a-uuid']) {
    const res = await app.inject({ method: 'GET', url: `/api/v1/indexing-jobs/${id}` });
    assert.equal(res.statusCode, 404);
    apiErrorResponseSchema.parse(res.json());
  }
});

test('GET /jobs?status=pending lists claimable work, bounded by limit', async (t) => {
  const ctx = await setup(t);
  const pending = await ctx.submit();
  const processing = await ctx.submit();
  const failed = await ctx.submit();
  const expired = await ctx.submit();
  const done = await ctx.submit();
  await ctx.claim(processing.indexingJobId);
  await ctx.claim(failed.indexingJobId);
  await ctx.post(`/api/v1/indexing-jobs/${failed.indexingJobId}/result`, {
    kind: 'failed',
    reason: 'x'
  });
  await ctx.claim(expired.indexingJobId);
  await ctx.expireLease(expired.indexingJobId);
  await ctx.claim(done.indexingJobId);
  await ctx.post(`/api/v1/indexing-jobs/${done.indexingJobId}/result`, {
    kind: 'rejected',
    reason: 'no'
  });

  const list = async (qs: string) =>
    indexingJobListResponseSchema.parse(
      (await ctx.app.inject({ method: 'GET', url: `/api/v1/indexing-jobs${qs}` })).json()
    );

  const ids = (await list('?status=pending')).map((j) => j.id);
  assert.deepEqual(
    new Set(ids),
    new Set([pending.indexingJobId, failed.indexingJobId, expired.indexingJobId])
  );
  assert.equal((await list('?status=pending&limit=2')).length, 2);
  assert.deepEqual(
    new Set((await list('?status=processing')).map((j) => j.id)),
    new Set([processing.indexingJobId, expired.indexingJobId])
  );
  assert.equal(
    (await ctx.app.inject({ method: 'GET', url: '/api/v1/indexing-jobs?limit=0' })).statusCode,
    400
  );
  assert.equal(
    (await ctx.app.inject({ method: 'GET', url: '/api/v1/indexing-jobs?limit=101' })).statusCode,
    400
  );
  assert.equal(
    (await ctx.app.inject({ method: 'GET', url: '/api/v1/indexing-jobs?status=bogus' })).statusCode,
    400
  );
});

test('claim moves pending to processing, returns the original file and counts the attempt', async (t) => {
  const ctx = await setup(t);
  const { indexingJobId, documentId } = await ctx.submit('Biscuit text', 'a note');

  const res = await ctx.claim(indexingJobId);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(claimedIndexingJobSchema.parse(res.json()), {
    jobId: indexingJobId,
    documentId,
    filename: 'a.txt',
    mimeType: 'text/plain',
    notes: 'a note',
    contentBase64: Buffer.from('Biscuit text').toString('base64'),
    attempts: 1
  });
});

test('claim merges the notes of a job submitted through POST /api/v1/jobs with the document hint', async (t) => {
  const ctx = await setup(t);
  const { payload, headers } = multipartBody([
    { name: 'metadata', value: JSON.stringify({ notes: 'About Biscuit', hints: ['Vet visit'] }) },
    { name: 'file', value: 'Biscuit text', filename: 'a.txt', type: 'text/plain' }
  ]);
  const { jobId } = jobSubmissionResponseSchema.parse(
    (await ctx.app.inject({ method: 'POST', url: '/api/v1/jobs', payload, headers })).json()
  );
  const detail = jobDetailSchema.parse(
    (await ctx.app.inject({ method: 'GET', url: `/api/v1/jobs/${jobId}` })).json()
  );

  const res = await ctx.claim(detail.documents[0]?.indexingJobId ?? '');

  assert.equal(res.statusCode, 200);
  assert.equal(claimedIndexingJobSchema.parse(res.json()).notes, 'About Biscuit\n\nVet visit');
});

test('of two concurrent claims exactly one wins', async (t) => {
  const ctx = await setup(t);
  const { indexingJobId } = await ctx.submit();

  const results = await Promise.all([
    ctx.claim(indexingJobId),
    ctx.claim(indexingJobId),
    ctx.claim(indexingJobId)
  ]);

  assert.deepEqual(results.map((r) => r.statusCode).sort(), [200, 409, 409]);
  const job = indexingJobSchema.parse(
    (await ctx.app.inject({ method: 'GET', url: `/api/v1/indexing-jobs/${indexingJobId}` })).json()
  );
  assert.equal(job.attempts, 1);
});

test('claiming a processing job, a finished job or an unknown job is refused', async (t) => {
  const ctx = await setup(t);
  const live = await ctx.submit();
  await ctx.claim(live.indexingJobId);
  assert.equal((await ctx.claim(live.indexingJobId)).statusCode, 409);

  const done = await ctx.submit();
  await ctx.claim(done.indexingJobId);
  await ctx.post(`/api/v1/indexing-jobs/${done.indexingJobId}/result`, {
    kind: 'rejected',
    reason: 'no'
  });
  assert.equal((await ctx.claim(done.indexingJobId)).statusCode, 409);
  const finished = indexingJobSchema.parse(
    (
      await ctx.app.inject({ method: 'GET', url: `/api/v1/indexing-jobs/${done.indexingJobId}` })
    ).json()
  );
  assert.deepEqual(
    [finished.status, finished.outcome, finished.attempts],
    ['succeeded', 'rejected', 1]
  );

  assert.equal((await ctx.claim('00000000-0000-4000-8000-000000000000')).statusCode, 404);
  assert.equal((await ctx.claim('nope')).statusCode, 404);
});

test('a job whose lease expired is claimable again and attempts count both claims', async (t) => {
  const ctx = await setup(t);
  const { indexingJobId } = await ctx.submit();

  assert.equal((await ctx.claim(indexingJobId)).statusCode, 200);
  assert.equal((await ctx.claim(indexingJobId)).statusCode, 409);
  await ctx.expireLease(indexingJobId);
  const again = await ctx.claim(indexingJobId);

  assert.equal(again.statusCode, 200);
  assert.equal(claimedIndexingJobSchema.parse(again.json()).attempts, 2);
});

test('an expired lease at the attempt cap is refused, unlisted and left failed', async (t) => {
  const ctx = await setup(t);
  const { indexingJobId } = await ctx.submit();
  const cap = 3;
  for (let attempt = 1; attempt <= cap; attempt++) {
    assert.equal((await ctx.claim(indexingJobId)).statusCode, 200);
    await ctx.expireLease(indexingJobId);
  }

  const listed = await ctx.app.inject({
    method: 'GET',
    url: '/api/v1/indexing-jobs?status=pending'
  });
  assert.deepEqual(indexingJobListResponseSchema.parse(listed.json()), []);
  assert.equal((await ctx.claim(indexingJobId)).statusCode, 409);

  const stored = await ctx.app.inject({
    method: 'GET',
    url: `/api/v1/indexing-jobs/${indexingJobId}`
  });
  const job = indexingJobSchema.parse(stored.json());
  assert.deepEqual(
    [job.status, job.attempts, job.reason],
    ['failed', cap, 'Processing never finished.']
  );
});

test('a failed job is claimable again for retry', async (t) => {
  const ctx = await setup(t);
  const { indexingJobId } = await ctx.submit();
  await ctx.claim(indexingJobId);
  await ctx.post(`/api/v1/indexing-jobs/${indexingJobId}/result`, {
    kind: 'failed',
    reason: 'down'
  });

  const res = await ctx.claim(indexingJobId);

  assert.equal(res.statusCode, 200);
  assert.equal(claimedIndexingJobSchema.parse(res.json()).attempts, 2);
});

test('a job that has failed JOB_MAX_ATTEMPTS times is refused, unlisted and keeps its reason', async (t) => {
  const ctx = await setup(t);
  const { indexingJobId } = await ctx.submit();
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    assert.equal((await ctx.claim(indexingJobId)).statusCode, 200);
    await ctx.post(`/api/v1/indexing-jobs/${indexingJobId}/result`, {
      kind: 'failed',
      reason: `down ${String(attempt)}`
    });
  }

  assert.equal((await ctx.claim(indexingJobId)).statusCode, 409);
  const listed = indexingJobListResponseSchema.parse(
    (await ctx.app.inject({ method: 'GET', url: '/api/v1/indexing-jobs?status=pending' })).json()
  );
  assert.deepEqual(listed, []);
  const got = indexingJobSchema.parse(
    (await ctx.app.inject({ method: 'GET', url: `/api/v1/indexing-jobs/${indexingJobId}` })).json()
  );
  assert.deepEqual([got.status, got.attempts, got.reason], ['failed', 3, 'down 3']);
});

test('GET /jobs?status=pending lists pending jobs before failed ones even when the failed one is older', async (t) => {
  const ctx = await setup(t);
  const failed = await ctx.submit();
  const pending = await ctx.submit();
  await ctx.claim(failed.indexingJobId);
  await ctx.post(`/api/v1/indexing-jobs/${failed.indexingJobId}/result`, {
    kind: 'failed',
    reason: 'x'
  });
  await ctx.client.query(
    "UPDATE indexing_jobs SET created_at = now() - interval '1 hour' WHERE id = $1",
    [failed.indexingJobId]
  );

  const listed = indexingJobListResponseSchema.parse(
    (await ctx.app.inject({ method: 'GET', url: '/api/v1/indexing-jobs?status=pending' })).json()
  );

  assert.deepEqual(
    listed.map((j) => j.id),
    [pending.indexingJobId, failed.indexingJobId]
  );
});

test('an accepted result records the corgi, links the job and lists the corgi', async (t) => {
  const ctx = await setup(t);
  const { indexingJobId } = await ctx.submit();
  await ctx.claim(indexingJobId);

  const res = await ctx.post(`/api/v1/indexing-jobs/${indexingJobId}/result`, accepted());

  assert.equal(res.statusCode, 200);
  const job = indexingJobSchema.parse(res.json());
  assert.deepEqual([job.status, job.outcome, job.reason], ['succeeded', 'accepted', null]);
  const [corgi, ...rest] = await listCorgis(ctx);
  assert.equal(rest.length, 0);
  assert.deepEqual(
    [corgi?.name, corgi?.breed, corgi?.birthDate, corgi?.description],
    ['Biscuit', 'pembroke', '2022-03-04', 'Friendly']
  );
  assert.equal(job.corgiId, corgi?.id);
});

test('a rejected result writes no corgi and a failed one leaves the job retryable', async (t) => {
  const ctx = await setup(t);
  const a = await ctx.submit();
  await ctx.claim(a.indexingJobId);
  const rej = await ctx.post(`/api/v1/indexing-jobs/${a.indexingJobId}/result`, {
    kind: 'rejected',
    reason: 'Not a corgi'
  });
  assert.equal(indexingJobSchema.parse(rej.json()).outcome, 'rejected');

  const b = await ctx.submit();
  await ctx.claim(b.indexingJobId);
  const fail = await ctx.post(`/api/v1/indexing-jobs/${b.indexingJobId}/result`, {
    kind: 'failed',
    reason: 'Embedder down'
  });
  assert.equal(indexingJobSchema.parse(fail.json()).status, 'failed');

  assert.deepEqual(await listCorgis(ctx), []);
  assert.equal((await ctx.claim(b.indexingJobId)).statusCode, 200);
});

test('an invalid result body is a 400 and writes nothing', async (t) => {
  const ctx = await setup(t);
  const { indexingJobId } = await ctx.submit();
  await ctx.claim(indexingJobId);
  const bad = [
    {
      kind: 'accepted',
      corgi:
        accepted().kind === 'accepted'
          ? { name: 'B', breed: 'poodle', birthDate: null, description: '' }
          : null,
      chunks: []
    },
    { kind: 'rejected' },
    {
      kind: 'accepted',
      corgi: { name: 'B', breed: null, birthDate: null, description: '' },
      chunks: [{ chunkIndex: 0, content: 'x', embedding: [1, 2, 3] }]
    }
  ];
  for (const payload of bad) {
    const res = await ctx.post(`/api/v1/indexing-jobs/${indexingJobId}/result`, payload);
    assert.equal(res.statusCode, 400);
  }
  assert.deepEqual(await listCorgis(ctx), []);
});

test('a result for an unknown job is 404 and for an unclaimed job is 409', async (t) => {
  const ctx = await setup(t);
  const result = { kind: 'rejected', reason: 'no' };
  assert.equal(
    (await ctx.post('/api/v1/indexing-jobs/00000000-0000-4000-8000-000000000000/result', result))
      .statusCode,
    404
  );
  const { indexingJobId } = await ctx.submit();
  assert.equal(
    (await ctx.post(`/api/v1/indexing-jobs/${indexingJobId}/result`, result)).statusCode,
    409
  );
});

test('recording a result twice returns the stored result and writes nothing more', async (t) => {
  const ctx = await setup(t);
  const { indexingJobId } = await ctx.submit();
  await ctx.claim(indexingJobId);

  const first = await ctx.post(`/api/v1/indexing-jobs/${indexingJobId}/result`, accepted());
  const second = await ctx.post(
    `/api/v1/indexing-jobs/${indexingJobId}/result`,
    accepted('Someone Else')
  );
  const third = await ctx.post(`/api/v1/indexing-jobs/${indexingJobId}/result`, {
    kind: 'failed',
    reason: 'late'
  });

  assert.equal(second.statusCode, 200);
  assert.deepEqual(second.json(), first.json());
  assert.deepEqual(third.json(), first.json());
  assert.equal((await listCorgis(ctx)).length, 1);
});

test('concurrent results for one job store one corgi', async (t) => {
  const ctx = await setup(t);
  const { indexingJobId } = await ctx.submit();
  await ctx.claim(indexingJobId);

  const results = await Promise.all([
    ctx.post(`/api/v1/indexing-jobs/${indexingJobId}/result`, accepted()),
    ctx.post(`/api/v1/indexing-jobs/${indexingJobId}/result`, accepted())
  ]);

  assert.deepEqual(
    results.map((r) => r.statusCode),
    [200, 200]
  );
  assert.equal((await listCorgis(ctx)).length, 1);
});

test('a failure part-way through the write is a generic 500 and the job stays claimable', async (t) => {
  const ctx = await setup(t);
  const { indexingJobId } = await ctx.submit();
  await ctx.claim(indexingJobId);
  await ctx.client.exec(`
    create function fail_chunk() returns trigger language plpgsql as
      $$ begin raise exception 'forced failure postgres://corgi:secret@db/corgi_api'; end $$;
    create trigger fail_chunk before insert on document_chunks
      for each row when (new.content = 'second') execute function fail_chunk();
  `);

  const res = await ctx.post(`/api/v1/indexing-jobs/${indexingJobId}/result`, accepted());

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.json(), { error: 'Internal server error' });
  assert.doesNotMatch(res.body, /forced|secret|postgres:/);
  assert.deepEqual(await listCorgis(ctx), []);

  await ctx.expireLease(indexingJobId);
  assert.equal((await ctx.claim(indexingJobId)).statusCode, 200);
});

test('a name differing by case or spaces resolves to the same corgi and fills only missing details', async (t) => {
  const ctx = await setup(t);
  const first = await ctx.submit();
  await ctx.claim(first.indexingJobId);
  await ctx.post(
    `/api/v1/indexing-jobs/${first.indexingJobId}/result`,
    accepted('Biscuit', { breed: null, birthDate: null, description: '' })
  );

  const second = await ctx.submit();
  await ctx.claim(second.indexingJobId);
  const res = await ctx.post(`/api/v1/indexing-jobs/${second.indexingJobId}/result`, {
    ...accepted('  BISCUIT ', {
      breed: 'cardigan',
      birthDate: '2021-01-01',
      description: 'From doc 2'
    }),
    chunks: [{ chunkIndex: 0, content: 'other doc', embedding: vectorOf(EMBEDDING_DIMENSIONS) }]
  });
  assert.equal(res.statusCode, 200);

  let rows = await listCorgis(ctx);
  assert.equal(rows.length, 1);
  assert.deepEqual(
    [rows[0]?.name, rows[0]?.breed, rows[0]?.birthDate, rows[0]?.description],
    ['Biscuit', 'cardigan', '2021-01-01', 'From doc 2']
  );

  const third = await ctx.submit();
  await ctx.claim(third.indexingJobId);
  await ctx.post(`/api/v1/indexing-jobs/${third.indexingJobId}/result`, {
    ...accepted('biscuit', { breed: 'pembroke', birthDate: null, description: '' }),
    chunks: [{ chunkIndex: 0, content: 'third doc', embedding: vectorOf(EMBEDDING_DIMENSIONS) }]
  });
  rows = await listCorgis(ctx);
  assert.equal(rows.length, 1);
  assert.deepEqual(
    [rows[0]?.breed, rows[0]?.birthDate, rows[0]?.description],
    ['cardigan', '2021-01-01', 'From doc 2']
  );
  assert.equal(
    indexingJobSchema.parse(
      (
        await ctx.app.inject({ method: 'GET', url: `/api/v1/indexing-jobs/${third.indexingJobId}` })
      ).json()
    ).corgiId,
    rows[0]?.id
  );
});

test('a different name creates a new corgi and leaves existing ones unchanged', async (t) => {
  const ctx = await setup(t);
  for (const name of ['Biscuit', 'Waffles']) {
    const { indexingJobId } = await ctx.submit();
    await ctx.claim(indexingJobId);
    await ctx.post(`/api/v1/indexing-jobs/${indexingJobId}/result`, accepted(name));
  }
  const rows = await listCorgis(ctx);
  assert.deepEqual(rows.map((r) => r.name).sort(), ['Biscuit', 'Waffles']);
});

test('a photo with a non-JPEG type, non-base64 or empty data or data over the size limit is a 400 and writes nothing', async (t) => {
  const ctx = await setup(t);
  const { indexingJobId } = await ctx.submit();
  await ctx.claim(indexingJobId);
  const oversize = Buffer.alloc(MAX_FILE_BYTES + 1).toString('base64');
  const photos = [
    { mimeType: 'image/png', contentBase64: 'aGk=' },
    { mimeType: 'image/jpeg', contentBase64: 'not base64!' },
    { mimeType: 'image/jpeg', contentBase64: '' },
    { mimeType: 'image/jpeg', contentBase64: oversize }
  ];
  for (const photo of photos) {
    const res = await ctx.post(`/api/v1/indexing-jobs/${indexingJobId}/result`, {
      ...accepted(),
      photo
    });
    assert.equal(res.statusCode, 400);
  }
  assert.deepEqual(await listCorgis(ctx), []);
});

test('a rejected or failed result with a photo stores no photo and no corgi', async (t) => {
  const ctx = await setup(t);
  const photo = { mimeType: 'image/jpeg', contentBase64: 'aGk=' };
  for (const result of [
    { kind: 'rejected', reason: 'Not a corgi', photo },
    { kind: 'failed', reason: 'Voyage down', photo }
  ]) {
    const { indexingJobId } = await ctx.submit();
    await ctx.claim(indexingJobId);
    await ctx.post(`/api/v1/indexing-jobs/${indexingJobId}/result`, result);
  }
  assert.deepEqual(await listCorgis(ctx), []);
});
