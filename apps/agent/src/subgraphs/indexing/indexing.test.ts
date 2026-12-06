import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AIMessage, AIMessageChunk, HumanMessage } from '@langchain/core/messages';
import { MemorySaver } from '@langchain/langgraph';
import { CORGI_JOB_ID_KEY } from '@corgi-ai/shared';
import { createCanvas } from '@napi-rs/canvas';
import { createCorgiGraph } from '@/graph.ts';
import { PARSE_MAX_OUTPUT_TOKENS } from '@/constants.ts';
import { createPoller } from '@/indexing/poller.ts';
import { processIndexingJob } from '@/indexing/process-job.ts';
import { findJobId } from '@/subgraphs/indexing/nodes.ts';
import type { Embedder } from '@/indexing/embedder.ts';
import {
  claimedJob,
  fakeEmbedder,
  fakeStore,
  FakeStructuredModel,
  indexingJob,
  jobDetail,
  jobDocument,
  structuredAnswers,
  type FakeStore
} from '@/indexing/testing.ts';

const JOB_ID = '3f2b8c1e-5a47-4d6e-9b0a-1c2d3e4f5a6b';
const SECRET = 'sk-secret-key postgres://corgi:hunter2@db/corgi_api';

const responses = structuredAnswers;

const routed = { intent: 'indexing' };
const parsed = {
  readable: true,
  markdown: 'Biscuit is a Pembroke Welsh Corgi.',
  title: null,
  documentKind: 'other',
  documentDate: null
};
const corgiVerdict = { isDog: true, isCorgi: true, confidence: 0.9, reason: 'A corgi.' };
const profile = { name: 'Biscuit', breed: 'pembroke', birthDate: null, description: '' };

const indexingRun = async (
  model: FakeStructuredModel,
  deps: { store: FakeStore; embedder?: Embedder },
  text = `Please store this. job id: ${JOB_ID}`
) => {
  const result = await createCorgiGraph(model, {
    store: deps.store,
    embedder: deps.embedder ?? fakeEmbedder()
  }).invoke({ messages: [new HumanMessage(text)] });
  const reply = result.messages.at(-1);
  assert.ok(reply !== undefined && AIMessage.isInstance(reply));
  return { reply: reply.text, indexingResults: result.indexingResults, messages: result.messages };
};

test('an accepted document is stored and the reply and result say so', async () => {
  const { reply, indexingResults } = await indexingRun(
    responses(routed, parsed, corgiVerdict, profile),
    {
      store: fakeStore()
    }
  );
  assert.match(reply, /stored the information about Biscuit/);
  assert.deepEqual(indexingResults, [
    {
      jobId: JOB_ID,
      indexingJobId: 'job-1',
      status: 'succeeded',
      outcome: 'accepted',
      corgiId: 'corgi-1'
    }
  ]);
});

test('a rejected document is reported with its reason', async () => {
  const { reply, indexingResults } = await indexingRun(
    responses(routed, parsed, { ...corgiVerdict, isCorgi: false, reason: 'It is a Labrador.' }),
    { store: fakeStore() }
  );
  assert.match(reply, /did not store/);
  assert.match(reply, /It is a Labrador\./);
  assert.equal(indexingResults?.[0]?.outcome, 'rejected');
});

test('the job id can be attached to the message instead of written in it', async () => {
  const store = fakeStore();
  const read: string[] = [];
  const getJob = store.getJob.bind(store);
  store.getJob = (jobId) => (read.push(jobId), getJob(jobId));
  const result = await createCorgiGraph(responses(routed, parsed, corgiVerdict, profile), {
    store,
    embedder: fakeEmbedder()
  }).invoke({
    messages: [new HumanMessage({ content: 'store it', additional_kwargs: { jobId: 'job-9' } })]
  });
  assert.deepEqual(read, ['job-9']);
  assert.equal(result.indexingResults?.[0]?.jobId, 'job-9');
});

test('no referenced job asks for it, stores nothing and clears the results', async () => {
  const store = fakeStore();
  const { reply, indexingResults } = await indexingRun(responses(routed), { store }, 'save this');
  assert.match(reply, /submit your documents/);
  assert.deepEqual(indexingResults, []);
  assert.equal(store.claims.length, 0);
});

test('an already-finished job reports the recorded outcome and stores nothing again', async () => {
  const store = fakeStore({
    claim: { ok: false, failure: 'conflict' },
    job: {
      ok: true,
      value: indexingJob({ status: 'succeeded', outcome: 'rejected', reason: 'Not a corgi.' })
    }
  });
  const { reply, indexingResults } = await indexingRun(responses(routed), { store });
  assert.match(reply, /already processed/);
  assert.match(reply, /Not a corgi\./);
  assert.equal(indexingResults?.[0]?.outcome, 'rejected');
  assert.equal(store.recorded.length, 0);
});

test('a job already being processed says so without claiming success', async () => {
  const store = fakeStore({
    claim: { ok: false, failure: 'conflict' },
    job: { ok: true, value: indexingJob({ status: 'processing' }) }
  });
  const { reply, indexingResults } = await indexingRun(responses(routed), { store });
  assert.match(reply, /already being processed/);
  assert.deepEqual(indexingResults, []);
});

test('an unavailable store completes the run with a failed result and no claim of success', async () => {
  const { reply, indexingResults } = await indexingRun(responses(routed), {
    store: claimDownStore()
  });
  assert.match(reply, /could not store/);
  assert.doesNotMatch(reply, /I stored/);
  assert.equal(indexingResults?.[0]?.status, 'failed');
});

test('a failing embedder records the job failed and leaks nothing', async () => {
  const store = fakeStore();
  const embedder: Embedder = { embed: () => Promise.reject(new Error(SECRET)) };
  const { reply, indexingResults } = await indexingRun(
    responses(routed, parsed, corgiVerdict, profile),
    {
      store,
      embedder
    }
  );
  assert.equal(indexingResults?.[0]?.status, 'failed');
  assert.equal(store.recorded.length, 1);
  assert.equal(store.recorded[0]?.result.kind, 'failed');
  assert.doesNotMatch(reply, /sk-secret|postgres:|hunter2/);
  assert.doesNotMatch(JSON.stringify(store.recorded), /sk-secret|postgres:|hunter2/);
  assert.doesNotMatch(reply, /I stored/);
});

test('a store that fails the result write reports failure, not success', async () => {
  const store = fakeStore({ record: { ok: false, failure: 'unavailable' } });
  const { reply, indexingResults } = await indexingRun(
    responses(routed, parsed, corgiVerdict, profile),
    {
      store
    }
  );
  assert.equal(indexingResults?.[0]?.status, 'failed');
  assert.doesNotMatch(reply, /I stored/);
});

test('a model that throws mid-pipeline still completes the run as failed', async () => {
  const model = new FakeStructuredModel([JSON.stringify(routed), 'not json']);
  const { indexingResults } = await indexingRun(model, { store: fakeStore() });
  assert.equal(indexingResults?.[0]?.status, 'failed');
});

test('the stored outcome is reported when another processor recorded first', async () => {
  const store = fakeStore({
    record: {
      ok: true,
      value: indexingJob({
        status: 'succeeded',
        outcome: 'rejected',
        reason: 'Stored as a Labrador.'
      })
    }
  });
  const { reply, indexingResults } = await indexingRun(
    responses(routed, parsed, corgiVerdict, profile),
    { store }
  );
  assert.match(reply, /did not store/);
  assert.match(reply, /Stored as a Labrador\./);
  assert.doesNotMatch(reply, /I stored/);
  assert.equal(indexingResults?.[0]?.outcome, 'rejected');
});

const human = (content: string, kwargs: Record<string, unknown> = {}) =>
  new HumanMessage({ content, additional_kwargs: kwargs });

test('the job id is read from the contract key', () => {
  assert.equal(CORGI_JOB_ID_KEY, 'jobId');
  assert.equal(findJobId([human('store it', { [CORGI_JOB_ID_KEY]: JOB_ID })]), JOB_ID);
});

test('the job id is read from an explicit uuid in the text, and only a uuid', () => {
  assert.equal(findJobId([human(`please store job id: ${JOB_ID}`)]), JOB_ID);
  assert.equal(findJobId([human(`Job ID = ${JOB_ID.toUpperCase()}`)]), JOB_ID.toUpperCase());
  assert.equal(findJobId([human('job id: job-1')]), undefined);
});

test('a job id only in an earlier message is ignored', () => {
  const messages = [
    human(`job id: ${JOB_ID}`),
    new AIMessage('Stored.'),
    human('store the next one')
  ];
  assert.equal(findJobId(messages), undefined);
  assert.equal(
    findJobId([human('old', { [CORGI_JOB_ID_KEY]: JOB_ID }), human('again')]),
    undefined
  );
});

test('casual text with "job:" yields no job id', () => {
  assert.equal(findJobId([human('Great job: thanks')]), undefined);
  assert.equal(findJobId([human('Great job: thanks for storing it')]), undefined);
});

test('a second turn without a job id clears the first turn result', async () => {
  const graph = createCorgiGraph(
    responses(routed, parsed, corgiVerdict, profile, routed),
    {
      store: fakeStore(),
      embedder: fakeEmbedder()
    },
    new MemorySaver()
  );
  const config = { configurable: { thread_id: 'two-turns' } };

  const first = await graph.invoke({ messages: [new HumanMessage(`job id: ${JOB_ID}`)] }, config);
  assert.equal(first.indexingResults?.[0]?.jobId, JOB_ID);

  const second = await graph.invoke({ messages: [new HumanMessage('store another one')] }, config);
  assert.deepEqual(second.indexingResults, []);
  assert.match(second.messages.at(-1)?.text ?? '', /submit your documents/);
});

test('messages stream mode carries no router, parse, classify or extract output, and the reply arrives in values', async () => {
  const graph = createCorgiGraph(responses(routed, parsed, corgiVerdict, profile), {
    store: fakeStore(),
    embedder: fakeEmbedder()
  });
  let streamed = '';
  let finalMessages: unknown[] = [];
  // The indexing branch is a subgraph, and only `subgraphs: true` streams its model calls. The
  // node-built reply is not guaranteed to reach `messages` under default callback settings, so
  // the reply is read from `values`.
  for await (const [namespace, mode, data] of await graph.stream(
    { messages: [new HumanMessage(`job id: ${JOB_ID}`)] },
    { streamMode: ['messages', 'values'], subgraphs: true }
  )) {
    if (mode === 'messages') {
      const [chunk] = data;
      if (AIMessageChunk.isInstance(chunk) || AIMessage.isInstance(chunk)) streamed += chunk.text;
    } else if (namespace.length === 0) {
      finalMessages = data.messages;
    }
  }
  const reply = finalMessages.at(-1);
  assert.ok(AIMessage.isInstance(reply));
  assert.match(reply.text, /stored the information about Biscuit/);
  assert.doesNotMatch(streamed, /intent|readable|markdown|isCorgi|isDog|"name"/);
});

test('the photo location and image data are not streamed to the client', async () => {
  const canvas = createCanvas(100, 100);
  canvas.getContext('2d').fillRect(0, 0, 100, 100);
  const store = fakeStore({
    claim: {
      ok: true,
      value: claimedJob({
        filename: 'biscuit.png',
        mimeType: 'image/png',
        contentBase64: canvas.toBuffer('image/png').toString('base64')
      })
    }
  });
  const photoParsed = { ...parsed, photo: { page: 1, box: { x: 0, y: 0, w: 0.5, h: 0.5 } } };
  const graph = createCorgiGraph(responses(routed, photoParsed, corgiVerdict, profile), {
    store,
    embedder: fakeEmbedder()
  });
  let streamed = '';
  let finalMessages: unknown[] = [];
  for await (const [namespace, mode, data] of await graph.stream(
    { messages: [new HumanMessage(`job id: ${JOB_ID}`)] },
    { streamMode: ['messages', 'values'], subgraphs: true }
  )) {
    if (mode === 'messages') {
      const [chunk] = data;
      if (AIMessageChunk.isInstance(chunk) || AIMessage.isInstance(chunk)) streamed += chunk.text;
    } else if (namespace.length === 0) {
      finalMessages = data.messages;
    }
  }
  const reply = finalMessages.at(-1);
  assert.ok(AIMessage.isInstance(reply));
  assert.ok(store.recorded[0]?.result.kind === 'accepted');
  assert.ok(store.recorded[0].result.photo);
  assert.doesNotMatch(`${streamed}${reply.text}`, /"page"|"box"|contentBase64|image\/jpeg|\/9j\//);
});

const claimDownStore = () => fakeStore({ claim: { ok: false, failure: 'unavailable' } });

const failedStore = (reason: string, claim: 'conflict' | 'ok' = 'ok') =>
  fakeStore({
    ...(claim === 'conflict' && { claim: { ok: false, failure: 'conflict' } }),
    job: { ok: true, value: indexingJob({ status: 'failed', reason, attempts: 3 }) }
  });

test('a document too long to index says why and does not suggest trying again', async () => {
  const text = Array.from({ length: PARSE_MAX_OUTPUT_TOKENS + 1000 }, (_, i) => `w${String(i)}`);
  const store = fakeStore({
    claim: {
      ok: true,
      value: claimedJob({ contentBase64: Buffer.from(text.join(' ')).toString('base64') })
    }
  });
  const { reply, indexingResults } = await indexingRun(responses(routed), { store });
  assert.equal(indexingResults?.[0]?.status, 'failed');
  assert.match(reply, /too long to index/);
  assert.doesNotMatch(reply, /try again later/i);
});

test('a failed job at its attempt cap reports the stored reason and no retry', async () => {
  const store = failedStore('Processing never finished.', 'conflict');
  const { reply, indexingResults } = await indexingRun(responses(routed), { store });
  assert.equal(indexingResults?.[0]?.status, 'failed');
  assert.match(reply, /Processing never finished\./);
  assert.doesNotMatch(reply, /try again later/i);
});

test('an exhausted job says its attempts are used up, not that trying again later helps', async () => {
  const store = failedStore('The document could not be embedded.', 'conflict');
  const { reply, indexingResults } = await indexingRun(responses(routed), { store });
  assert.equal(indexingResults?.[0]?.status, 'failed');
  assert.equal(store.claims.length, 2);
  assert.match(reply, /used all its processing attempts/);
  assert.match(reply, /could not be embedded/);
  assert.doesNotMatch(reply, /try again later/i);
});

test('a refusal caused by another processor that then failed is claimed again and processed', async () => {
  const store = fakeStore({
    job: { ok: true, value: indexingJob({ status: 'failed', reason: 'x', attempts: 1 }) }
  });
  const claim = store.claimIndexingJob.bind(store);
  store.claimIndexingJob = async (jobId) =>
    store.claims.length === 0
      ? (store.claims.push(jobId), { ok: false, failure: 'conflict' })
      : claim(jobId);
  const { reply, indexingResults } = await indexingRun(
    responses(routed, parsed, corgiVerdict, profile),
    { store }
  );
  assert.equal(store.claims.length, 2);
  assert.equal(indexingResults?.[0]?.status, 'succeeded');
  assert.match(reply, /stored the information about Biscuit/);
});

test('a transient failure keeps the try-again wording', async () => {
  const embedder: Embedder = { embed: () => Promise.reject(new Error(SECRET)) };
  const { reply } = await indexingRun(responses(routed, parsed, corgiVerdict, profile), {
    store: fakeStore(),
    embedder
  });
  assert.match(reply, /try again later/);
});

test('a store that is down keeps the try-again wording', async () => {
  const { reply } = await indexingRun(responses(routed), { store: claimDownStore() });
  assert.match(reply, /try again later/);
});

test('a graph run completes while a polled processIndexingJob is still in flight', async () => {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let entered: () => void = () => undefined;
  const claimStarted = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const pollerStore = fakeStore({ pending: [indexingJob({ id: 'polled' })] });
  const claim = pollerStore.claimIndexingJob.bind(pollerStore);
  pollerStore.claimIndexingJob = async (jobId) => {
    entered();
    await gate;
    return claim(jobId);
  };
  const polled = createPoller({
    store: pollerStore,
    process: (jobId) =>
      processIndexingJob(
        responses(parsed, corgiVerdict, profile),
        { store: pollerStore, embedder: fakeEmbedder() },
        jobId
      ),
    intervalMs: 1
  });
  polled.start();
  try {
    await claimStarted;
    const result = await createCorgiGraph(responses({ intent: 'search' }), {
      store: fakeStore(),
      embedder: fakeEmbedder()
    }).invoke({ messages: [new HumanMessage('what vaccines does Biscuit need?')] });
    assert.match(result.messages.at(-1)?.text ?? '', /search logic is not implemented/);
    assert.deepEqual(pollerStore.recorded, []);
  } finally {
    release();
    await polled.stop();
  }
  assert.equal(pollerStore.recorded.length, 1);
});

const threeDocuments = () =>
  jobDetail(
    ['a', 'b', 'c'].map((name) =>
      jobDocument({ indexingJobId: `ij-${name}`, filename: `${name}.txt` })
    )
  );
const storedDocument = [parsed, corgiVerdict, profile];
const rejectedDocument = [parsed, { ...corgiVerdict, isCorgi: false, reason: 'It is a Labrador.' }];

test('a three-document job is stored one line per document, in order', async () => {
  const store = fakeStore({ detail: { ok: true, value: threeDocuments() } });
  const { reply, indexingResults } = await indexingRun(
    responses(routed, ...storedDocument, ...storedDocument, ...storedDocument),
    { store }
  );
  assert.deepEqual(store.claims, ['ij-a', 'ij-b', 'ij-c']);
  const lines = reply.split('\n');
  assert.equal(lines.length, 3);
  assert.match(lines[0] ?? '', /^a\.txt: I stored the information about Biscuit/);
  assert.match(lines[1] ?? '', /^b\.txt: I stored/);
  assert.match(lines[2] ?? '', /^c\.txt: I stored/);
  assert.deepEqual(
    indexingResults?.map((r) => [r.jobId, r.indexingJobId, r.outcome]),
    [
      [JOB_ID, 'ij-a', 'accepted'],
      [JOB_ID, 'ij-b', 'accepted'],
      [JOB_ID, 'ij-c', 'accepted']
    ]
  );
});

test('a rejected document does not stop the others', async () => {
  const store = fakeStore({ detail: { ok: true, value: threeDocuments() } });
  const { reply, indexingResults } = await indexingRun(
    responses(routed, ...storedDocument, ...rejectedDocument, ...storedDocument),
    { store }
  );
  const lines = reply.split('\n');
  assert.match(lines[0] ?? '', /^a\.txt: I stored/);
  assert.match(lines[1] ?? '', /^b\.txt: I did not store this document: It is a Labrador\./);
  assert.match(lines[2] ?? '', /^c\.txt: I stored/);
  assert.deepEqual(
    indexingResults?.map((r) => r.outcome),
    ['accepted', 'rejected', 'accepted']
  );
});

test('a failing document is reported while the others are stored', async () => {
  const store = fakeStore({ detail: { ok: true, value: threeDocuments() } });
  const real = fakeEmbedder();
  let calls = 0;
  const embedder: Embedder = {
    embed: (texts) => (++calls === 2 ? Promise.reject(new Error(SECRET)) : real.embed(texts))
  };
  const { reply, indexingResults } = await indexingRun(
    responses(routed, ...storedDocument, ...storedDocument, ...storedDocument),
    { store, embedder }
  );
  const lines = reply.split('\n');
  assert.match(lines[0] ?? '', /^a\.txt: I stored/);
  assert.match(lines[1] ?? '', /^b\.txt: I could not store/);
  assert.match(lines[2] ?? '', /^c\.txt: I stored/);
  assert.deepEqual(
    indexingResults?.map((r) => r.status),
    ['succeeded', 'failed', 'succeeded']
  );
  assert.doesNotMatch(reply, /sk-secret|postgres:|hunter2/);
});

test('a document held by the poller is reported in progress and the rest still run', async () => {
  const store = fakeStore({ detail: { ok: true, value: threeDocuments() } });
  const claim = store.claimIndexingJob.bind(store);
  store.claimIndexingJob = (jobId) =>
    jobId === 'ij-b'
      ? (store.claims.push(jobId), Promise.resolve({ ok: false, failure: 'conflict' } as const))
      : claim(jobId);
  store.getIndexingJob = () =>
    Promise.resolve({ ok: true, value: indexingJob({ id: 'ij-b', status: 'processing' }) });
  const { reply, indexingResults } = await indexingRun(
    responses(routed, ...storedDocument, ...storedDocument),
    { store }
  );
  const lines = reply.split('\n');
  assert.match(lines[1] ?? '', /^b\.txt: That document is already being processed/);
  assert.match(lines[2] ?? '', /^c\.txt: I stored/);
  assert.deepEqual(
    indexingResults?.map((r) => r.indexingJobId),
    ['ij-a', 'ij-c']
  );
});

test('a document that already finished is reported from its recorded outcome', async () => {
  const store = fakeStore({ detail: { ok: true, value: threeDocuments() } });
  const claim = store.claimIndexingJob.bind(store);
  store.claimIndexingJob = (jobId) =>
    jobId === 'ij-a'
      ? (store.claims.push(jobId), Promise.resolve({ ok: false, failure: 'conflict' } as const))
      : claim(jobId);
  store.getIndexingJob = () =>
    Promise.resolve({
      ok: true,
      value: indexingJob({
        id: 'ij-a',
        status: 'succeeded',
        outcome: 'rejected',
        reason: 'Not a corgi.'
      })
    });
  const { reply, indexingResults } = await indexingRun(
    responses(routed, ...storedDocument, ...storedDocument),
    { store }
  );
  assert.match(
    reply.split('\n')[0] ?? '',
    /^a\.txt: This document was already processed.*Not a corgi\./
  );
  assert.deepEqual(
    indexingResults?.map((r) => [r.indexingJobId, r.outcome]),
    [
      ['ij-a', 'rejected'],
      ['ij-b', 'accepted'],
      ['ij-c', 'accepted']
    ]
  );
  assert.equal(store.recorded.length, 2);
});

test('an unknown job says so, stores nothing and reports no outcomes', async () => {
  const store = fakeStore({ detail: { ok: false, failure: 'not_found' } });
  const { reply, indexingResults } = await indexingRun(responses(routed), { store });
  assert.match(reply, /could not find that submission/);
  assert.deepEqual(indexingResults, []);
  assert.equal(store.claims.length, 0);
});

test('a job that cannot be read stores nothing, reports no outcomes and says to try later', async () => {
  const store = fakeStore({ detail: { ok: false, failure: 'unavailable' } });
  const { reply, indexingResults } = await indexingRun(responses(routed), { store });
  assert.match(reply, /nothing was stored/);
  assert.match(reply, /try again later/);
  assert.doesNotMatch(reply, /I stored/);
  assert.deepEqual(indexingResults, []);
  assert.equal(store.claims.length, 0);
  assert.equal(store.recorded.length, 0);
});

test('with the store down every document is reported failed and none as stored', async () => {
  const store = fakeStore({
    detail: { ok: true, value: threeDocuments() },
    claim: { ok: false, failure: 'unavailable' }
  });
  const { reply, indexingResults } = await indexingRun(responses(routed), { store });
  const lines = reply.split('\n');
  assert.equal(lines.length, 3);
  for (const line of lines) assert.match(line, /^[abc]\.txt: I could not store/);
  assert.doesNotMatch(reply, /I stored/);
  assert.deepEqual(
    indexingResults?.map((r) => r.status),
    ['failed', 'failed', 'failed']
  );
  assert.equal(store.recorded.length, 0);
});

test('documents are processed one at a time', async () => {
  const store = fakeStore({ detail: { ok: true, value: threeDocuments() } });
  const events: string[] = [];
  let active = 0;
  let overlap = 0;
  const claim = store.claimIndexingJob.bind(store);
  const record = store.recordIndexingJobResult.bind(store);
  store.claimIndexingJob = async (jobId) => {
    active += 1;
    overlap = Math.max(overlap, active);
    events.push(`claim ${jobId}`);
    await Promise.resolve();
    return claim(jobId);
  };
  store.recordIndexingJobResult = async (jobId, result) => {
    events.push(`record ${jobId}`);
    const recorded = await record(jobId, result);
    active -= 1;
    return recorded;
  };
  await indexingRun(responses(routed, ...storedDocument, ...storedDocument, ...storedDocument), {
    store
  });
  assert.equal(overlap, 1);
  assert.deepEqual(events, [
    'claim ij-a',
    'record ij-a',
    'claim ij-b',
    'record ij-b',
    'claim ij-c',
    'record ij-c'
  ]);
});

test('a second run replaces the first run results', async () => {
  const store = fakeStore();
  const getJob = store.getJob.bind(store);
  store.getJob = (jobId) =>
    jobId === JOB_ID ? Promise.resolve({ ok: true, value: threeDocuments() }) : getJob(jobId);
  const graph = createCorgiGraph(
    responses(
      routed,
      ...storedDocument,
      ...storedDocument,
      ...storedDocument,
      routed,
      ...storedDocument
    ),
    { store, embedder: fakeEmbedder() },
    new MemorySaver()
  );
  const config = { configurable: { thread_id: 'replace' } };

  const first = await graph.invoke({ messages: [new HumanMessage(`job id: ${JOB_ID}`)] }, config);
  assert.equal(first.indexingResults?.length, 3);

  const otherJob = '4a3b8c1e-5a47-4d6e-9b0a-1c2d3e4f5a6b';
  const second = await graph.invoke(
    { messages: [new HumanMessage(`job id: ${otherJob}`)] },
    config
  );
  assert.deepEqual(
    second.indexingResults?.map((r) => r.jobId),
    [otherJob]
  );
});
