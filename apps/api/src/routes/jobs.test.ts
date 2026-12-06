import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_FILE_BYTES,
  MAX_FILES_PER_JOB,
  MAX_JOB_NAME_LENGTH,
  MAX_NOTE_LENGTH,
  SUPPORTED_MIME_TYPES,
  apiErrorResponseSchema,
  jobDetailSchema,
  jobPageResponseSchema,
  jobSubmissionResponseSchema
} from '@corgi-ai/shared';
import { buildTestApp, multipartBody } from '@/testing.ts';

type Ctx = Parameters<typeof buildTestApp>[0];
type Parts = Parameters<typeof multipartBody>[0];

const textFile = (filename: string, value = 'Biscuit visited the vet.') => ({
  name: 'file',
  value,
  filename,
  type: 'text/plain'
});
const metadata = (value: object | string) => ({
  name: 'metadata',
  value: typeof value === 'string' ? value : JSON.stringify(value)
});

async function setup(t: Ctx) {
  const ctx = await buildTestApp(t);
  const submit = (parts: Parts) => {
    const { payload, headers } = multipartBody(parts);
    return ctx.app.inject({ method: 'POST', url: '/api/v1/jobs', payload, headers });
  };
  const list = async (query = '') => {
    const res = await ctx.app.inject({ method: 'GET', url: `/api/v1/jobs${query}` });
    assert.equal(res.statusCode, 200);
    return jobPageResponseSchema.parse(res.json());
  };
  const submitted = async (parts: Parts) => {
    const res = await submit(parts);
    assert.equal(res.statusCode, 201);
    return jobSubmissionResponseSchema.parse(res.json());
  };
  return { ...ctx, submit, list, submitted };
}

test('POST /api/v1/jobs stores the job and returns the document ids in submission order', async (t) => {
  const { submitted, app } = await setup(t);

  const { jobId, documentIds } = await submitted([
    metadata({ name: 'Vet visit', notes: 'Biscuit', hints: ['first', null, 'third'] }),
    textFile('a.txt'),
    textFile('b.txt'),
    textFile('c.txt')
  ]);

  const detail = jobDetailSchema.parse(
    (await app.inject({ method: 'GET', url: `/api/v1/jobs/${jobId}` })).json()
  );
  assert.deepEqual(
    detail.documents.map((d) => [d.documentId, d.filename, d.hint]),
    [
      [documentIds[0], 'a.txt', 'first'],
      [documentIds[1], 'b.txt', null],
      [documentIds[2], 'c.txt', 'third']
    ]
  );
  assert.deepEqual(
    [detail.name, detail.notes, detail.status],
    ['Vet visit', 'Biscuit', 'processing']
  );
});

test('metadata sent after the files is honoured and is optional', async (t) => {
  const { submitted, submit, app } = await setup(t);

  const after = await submitted([textFile('a.txt'), metadata({ name: 'Late' })]);
  const none = await submit([textFile('a.txt')]);

  const detail = jobDetailSchema.parse(
    (await app.inject({ method: 'GET', url: `/api/v1/jobs/${after.jobId}` })).json()
  );
  assert.equal(detail.name, 'Late');
  assert.equal(none.statusCode, 201);
});

test('Markdown sent as octet-stream and every supported type are accepted', async (t) => {
  const { submit } = await setup(t);
  const bytes = Buffer.from([0x00, 0xff, 0x10, 0x80, 0x25, 0x50]);

  const markdown = await submit([
    { name: 'file', value: '# Biscuit', filename: 'plan.md', type: 'application/octet-stream' }
  ]);
  const binary = await submit([
    { name: 'file', value: bytes, filename: 'biscuit.pdf', type: 'application/pdf' },
    { name: 'file', value: bytes, filename: 'biscuit.png', type: 'image/png' },
    { name: 'file', value: bytes, filename: 'biscuit.jpg', type: 'image/jpeg' },
    { name: 'file', value: bytes, filename: 'biscuit.gif', type: 'image/gif' },
    { name: 'file', value: bytes, filename: 'biscuit.webp', type: 'image/webp' }
  ]);

  assert.deepEqual([markdown.statusCode, binary.statusCode], [201, 201]);
});

test('an unsupported type is a 415 naming the file and the supported types', async (t) => {
  const { submit, list } = await setup(t);

  const res = await submit([
    textFile('ok.txt'),
    { name: 'file', value: 'x', filename: 'scan.docx', type: 'application/msword' }
  ]);

  assert.equal(res.statusCode, 415);
  const { error } = apiErrorResponseSchema.parse(res.json());
  assert.match(error, /scan\.docx/);
  assert.doesNotMatch(error, /ok\.txt/);
  assert.match(error, /application\/pdf/);
  assert.equal((await list()).total, 0);
});

test('the 415 names every supported type', async (t) => {
  const { submit } = await setup(t);

  const res = await submit([
    { name: 'file', value: 'x', filename: 'scan.docx', type: 'application/msword' }
  ]);

  const { error } = apiErrorResponseSchema.parse(res.json());
  for (const type of SUPPORTED_MIME_TYPES) assert.ok(error.includes(type), `names ${type}`);
});

test('Markdown declared as text/markdown is accepted', async (t) => {
  const { submit } = await setup(t);

  const res = await submit([
    { name: 'file', value: '# Biscuit', filename: 'plan.md', type: 'text/markdown' }
  ]);

  assert.equal(res.statusCode, 201);
});

test('an oversized file is a 413 naming the file', async (t) => {
  const { submit, list } = await setup(t);

  const res = await submit([
    textFile('ok.txt'),
    textFile('big.txt', 'a'.repeat(MAX_FILE_BYTES + 1))
  ]);

  assert.equal(res.statusCode, 413);
  assert.match(apiErrorResponseSchema.parse(res.json()).error, /big\.txt/);
  assert.equal((await list()).total, 0);
});

test('an unsupported and an oversized file together are a 415 naming both', async (t) => {
  const { submit, list } = await setup(t);

  const res = await submit([
    { name: 'file', value: 'x', filename: 'scan.docx', type: 'application/msword' },
    textFile('big.txt', 'a'.repeat(MAX_FILE_BYTES + 1))
  ]);

  assert.equal(res.statusCode, 415);
  const { error } = apiErrorResponseSchema.parse(res.json());
  assert.match(error, /scan\.docx/);
  assert.match(error, /big\.txt/);
  assert.equal((await list()).total, 0);
});

test('a file exactly at the size limit is accepted', async (t) => {
  const { submit } = await setup(t);

  const res = await submit([textFile('edge.txt', 'a'.repeat(MAX_FILE_BYTES))]);

  assert.equal(res.statusCode, 201);
});

test('blank name, notes and hints are stored as not set', async (t) => {
  const { submitted, app } = await setup(t);

  const { jobId } = await submitted([
    metadata({ name: '  ', notes: '', hints: ['   ', ''] }),
    textFile('a.txt'),
    textFile('b.txt')
  ]);

  const detail = jobDetailSchema.parse(
    (await app.inject({ method: 'GET', url: `/api/v1/jobs/${jobId}` })).json()
  );
  assert.deepEqual(
    [detail.name, detail.notes, ...detail.documents.map((d) => d.hint)],
    [null, null, null, null]
  );
});

test('more than five files is a 400 and stores nothing', async (t) => {
  const { submit, list } = await setup(t);

  const res = await submit(
    Array.from({ length: MAX_FILES_PER_JOB + 1 }, (_, i) => textFile(`f${String(i)}.txt`))
  );

  assert.equal(res.statusCode, 400);
  assert.match(apiErrorResponseSchema.parse(res.json()).error, /at most 5 files/);
  assert.equal((await list()).total, 0);
});

test('an invalid submission is a 400 and stores nothing', async (t) => {
  const { submit, list, app } = await setup(t);
  const invalid: Parts[] = [
    [metadata({ name: 'only metadata' })],
    [metadata('{not json'), textFile('a.txt')],
    [metadata({ name: 'n'.repeat(MAX_JOB_NAME_LENGTH + 1) }), textFile('a.txt')],
    [metadata({ notes: 'n'.repeat(MAX_NOTE_LENGTH + 1) }), textFile('a.txt')],
    [metadata({ hints: ['h'.repeat(MAX_NOTE_LENGTH + 1)] }), textFile('a.txt')],
    [metadata({ hints: ['one', 'two'] }), textFile('a.txt')]
  ];

  for (const parts of invalid) {
    const res = await submit(parts);
    assert.equal(res.statusCode, 400);
    apiErrorResponseSchema.parse(res.json());
  }
  const notMultipart = await app.inject({ method: 'POST', url: '/api/v1/jobs', payload: { a: 1 } });
  assert.equal(notMultipart.statusCode, 400);
  assert.equal((await list()).total, 0);
});

test('GET /api/v1/jobs lists newest first, filters by derived status and reports the total', async (t) => {
  const { submitted, list, client } = await setup(t);
  const first = await submitted([metadata({ name: 'first' }), textFile('a.txt')]);
  const second = await submitted([metadata({ name: 'second' }), textFile('b.txt')]);
  await client.query("UPDATE jobs SET created_at = now() - interval '1 hour' WHERE id = $1", [
    first.jobId
  ]);
  await client.query(
    "UPDATE indexing_jobs SET status = 'succeeded', outcome = 'accepted', attempts = 1 WHERE job_id = $1",
    [first.jobId]
  );

  const all = await list();
  const succeeded = await list('?status=succeeded');
  const processing = await list('?status=processing&pageSize=1');

  assert.deepEqual(
    all.items.map((j) => j.name),
    ['second', 'first']
  );
  assert.equal(all.total, 2);
  assert.deepEqual(
    succeeded.items.map((j) => j.id),
    [first.jobId]
  );
  assert.deepEqual([processing.items.map((j) => j.id), processing.total], [[second.jobId], 1]);
});

test('an invalid list query is a 400', async (t) => {
  const { app } = await setup(t);

  const res = await app.inject({ method: 'GET', url: '/api/v1/jobs?status=bogus' });

  assert.equal(res.statusCode, 400);
});

test('GET /api/v1/jobs/:id returns the detail with hints and indexing state', async (t) => {
  const { submitted, app } = await setup(t);
  const { jobId } = await submitted([metadata({ hints: ['for a'] }), textFile('a.txt')]);

  const res = await app.inject({ method: 'GET', url: `/api/v1/jobs/${jobId}` });

  assert.equal(res.statusCode, 200);
  const detail = jobDetailSchema.parse(res.json());
  assert.deepEqual(
    detail.documents.map((d) => [d.hint, d.status, d.attempts]),
    [['for a', 'pending', 0]]
  );
});

test('an unknown or malformed job id is a 404', async (t) => {
  const { app } = await setup(t);

  for (const id of ['00000000-0000-4000-8000-000000000000', 'not-a-uuid']) {
    const res = await app.inject({ method: 'GET', url: `/api/v1/jobs/${id}` });
    assert.equal(res.statusCode, 404);
    apiErrorResponseSchema.parse(res.json());
  }
});

test('a service failure is a generic 500 that leaks no connection string or stack', async (t) => {
  const failure = () =>
    Promise.reject(new Error('connect ECONNREFUSED postgres://corgi:secret@db:5432/corgi_api'));
  const { app } = await buildTestApp(t, {
    jobs: { submit: failure, list: failure, get: failure }
  });
  const { payload, headers } = multipartBody([textFile('a.txt')]);
  const id = '00000000-0000-4000-8000-000000000000';

  const responses = [
    await app.inject({ method: 'POST', url: '/api/v1/jobs', payload, headers }),
    await app.inject({ method: 'GET', url: '/api/v1/jobs' }),
    await app.inject({ method: 'GET', url: `/api/v1/jobs/${id}` })
  ];

  for (const res of responses) {
    assert.equal(res.statusCode, 500);
    assert.deepEqual(res.json(), { error: 'Internal server error' });
    assert.doesNotMatch(res.body, /ECONNREFUSED|secret|postgres:|\bat /);
  }
});

test('a submission whose insert fails is a generic 500 and stores nothing', async (t) => {
  const { submit, list, client } = await setup(t);
  await client.exec(`
    create function fail_job() returns trigger language plpgsql as
      $$ begin raise exception 'forced failure postgres://corgi:secret@db/corgi_api'; end $$;
    create trigger fail_job before insert on indexing_jobs
      for each row execute function fail_job();
  `);

  const res = await submit([textFile('a.txt'), textFile('b.txt')]);

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.json(), { error: 'Internal server error' });
  assert.doesNotMatch(res.body, /forced|secret|postgres:/);
  await client.exec('drop trigger fail_job on indexing_jobs');
  assert.equal((await list()).total, 0);
});
