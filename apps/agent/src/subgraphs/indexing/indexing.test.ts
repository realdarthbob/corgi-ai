import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AIMessage, AIMessageChunk, HumanMessage } from '@langchain/core/messages';
import { MemorySaver } from '@langchain/langgraph';
import { CORGI_JOB_ID_KEY } from '@corgi-ai/shared';
import { createCorgiGraph } from '@/graph.ts';
import { PARSE_MAX_OUTPUT_TOKENS } from '@/constants.ts';
import { createPoller } from '@/indexing/poller.ts';
import { processJob } from '@/indexing/process-job.ts';
import { findJobId } from '@/subgraphs/indexing/nodes.ts';
import type { Embedder } from '@/indexing/embedder.ts';
import {
  claimedJob,
  downStore,
  fakeEmbedder,
  fakeStore,
  FakeStructuredModel,
  indexingJob,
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
  return { reply: reply.text, indexingResult: result.indexingResult, messages: result.messages };
};

test('an accepted document is stored and the reply and result say so', async () => {
  const { reply, indexingResult } = await indexingRun(
    responses(routed, parsed, corgiVerdict, profile),
    {
      store: fakeStore()
    }
  );
  assert.match(reply, /stored the information about Biscuit/);
  assert.deepEqual(indexingResult, {
    jobId: JOB_ID,
    status: 'succeeded',
    outcome: 'accepted',
    corgiId: 'corgi-1'
  });
});

test('a rejected document is reported with its reason', async () => {
  const { reply, indexingResult } = await indexingRun(
    responses(routed, parsed, { ...corgiVerdict, isCorgi: false, reason: 'It is a Labrador.' }),
    { store: fakeStore() }
  );
  assert.match(reply, /did not store/);
  assert.match(reply, /It is a Labrador\./);
  assert.equal(indexingResult?.outcome, 'rejected');
});

test('the job id can be attached to the message instead of written in it', async () => {
  const store = fakeStore();
  const result = await createCorgiGraph(responses(routed, parsed, corgiVerdict, profile), {
    store,
    embedder: fakeEmbedder()
  }).invoke({
    messages: [new HumanMessage({ content: 'store it', additional_kwargs: { jobId: 'job-9' } })]
  });
  assert.deepEqual(store.claims, ['job-9']);
  assert.equal(result.indexingResult?.jobId, 'job-9');
});

test('no referenced document asks for it, stores nothing and clears the result', async () => {
  const store = fakeStore();
  const { reply, indexingResult } = await indexingRun(responses(routed), { store }, 'save this');
  assert.match(reply, /submit the document/);
  assert.equal(indexingResult, undefined);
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
  const { reply, indexingResult } = await indexingRun(responses(routed), { store });
  assert.match(reply, /already processed/);
  assert.match(reply, /Not a corgi\./);
  assert.equal(indexingResult?.outcome, 'rejected');
  assert.equal(store.recorded.length, 0);
});

test('a job already being processed says so without claiming success', async () => {
  const store = fakeStore({
    claim: { ok: false, failure: 'conflict' },
    job: { ok: true, value: indexingJob({ status: 'processing' }) }
  });
  const { reply, indexingResult } = await indexingRun(responses(routed), { store });
  assert.match(reply, /already being processed/);
  assert.equal(indexingResult, undefined);
});

test('an unavailable store completes the run with a failed result and no claim of success', async () => {
  const { reply, indexingResult } = await indexingRun(responses(routed), { store: downStore() });
  assert.match(reply, /could not store/);
  assert.doesNotMatch(reply, /I stored/);
  assert.equal(indexingResult?.status, 'failed');
});

test('a failing embedder records the job failed and leaks nothing', async () => {
  const store = fakeStore();
  const embedder: Embedder = { embed: () => Promise.reject(new Error(SECRET)) };
  const { reply, indexingResult } = await indexingRun(
    responses(routed, parsed, corgiVerdict, profile),
    {
      store,
      embedder
    }
  );
  assert.equal(indexingResult?.status, 'failed');
  assert.equal(store.recorded.length, 1);
  assert.equal(store.recorded[0]?.result.kind, 'failed');
  assert.doesNotMatch(reply, /sk-secret|postgres:|hunter2/);
  assert.doesNotMatch(JSON.stringify(store.recorded), /sk-secret|postgres:|hunter2/);
  assert.doesNotMatch(reply, /I stored/);
});

test('a store that fails the result write reports failure, not success', async () => {
  const store = fakeStore({ record: { ok: false, failure: 'unavailable' } });
  const { reply, indexingResult } = await indexingRun(
    responses(routed, parsed, corgiVerdict, profile),
    {
      store
    }
  );
  assert.equal(indexingResult?.status, 'failed');
  assert.doesNotMatch(reply, /I stored/);
});

test('a model that throws mid-pipeline still completes the run as failed', async () => {
  const model = new FakeStructuredModel([JSON.stringify(routed), 'not json']);
  const { indexingResult } = await indexingRun(model, { store: fakeStore() });
  assert.equal(indexingResult?.status, 'failed');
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
  const { reply, indexingResult } = await indexingRun(
    responses(routed, parsed, corgiVerdict, profile),
    { store }
  );
  assert.match(reply, /did not store/);
  assert.match(reply, /Stored as a Labrador\./);
  assert.doesNotMatch(reply, /I stored/);
  assert.equal(indexingResult?.outcome, 'rejected');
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
  assert.equal(first.indexingResult?.jobId, JOB_ID);

  const second = await graph.invoke({ messages: [new HumanMessage('store another one')] }, config);
  assert.equal(second.indexingResult, undefined);
  assert.match(second.messages.at(-1)?.text ?? '', /submit the document/);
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
  const { reply, indexingResult } = await indexingRun(responses(routed), { store });
  assert.equal(indexingResult?.status, 'failed');
  assert.match(reply, /too long to index/);
  assert.doesNotMatch(reply, /try again later/i);
});

test('a failed job at its attempt cap reports the stored reason and no retry', async () => {
  const store = failedStore('Processing never finished.', 'conflict');
  const { reply, indexingResult } = await indexingRun(responses(routed), { store });
  assert.equal(indexingResult?.status, 'failed');
  assert.match(reply, /Processing never finished\./);
  assert.doesNotMatch(reply, /try again later/i);
});

test('an exhausted job says its attempts are used up, not that trying again later helps', async () => {
  const store = failedStore('The document could not be embedded.', 'conflict');
  const { reply, indexingResult } = await indexingRun(responses(routed), { store });
  assert.equal(indexingResult?.status, 'failed');
  assert.equal(store.claims.length, 2);
  assert.match(reply, /used all its processing attempts/);
  assert.match(reply, /could not be embedded/);
  assert.doesNotMatch(reply, /try again later/i);
});

test('a refusal caused by another processor that then failed is claimed again and processed', async () => {
  const store = fakeStore({
    job: { ok: true, value: indexingJob({ status: 'failed', reason: 'x', attempts: 1 }) }
  });
  const claim = store.claimJob.bind(store);
  store.claimJob = async (jobId) =>
    store.claims.length === 0
      ? (store.claims.push(jobId), { ok: false, failure: 'conflict' })
      : claim(jobId);
  const { reply, indexingResult } = await indexingRun(
    responses(routed, parsed, corgiVerdict, profile),
    { store }
  );
  assert.equal(store.claims.length, 2);
  assert.equal(indexingResult?.status, 'succeeded');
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
  const { reply } = await indexingRun(responses(routed), { store: downStore() });
  assert.match(reply, /try again later/);
});

test('a graph run completes while a polled processJob is still in flight', async () => {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let entered: () => void = () => undefined;
  const claimStarted = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const pollerStore = fakeStore({ pending: [indexingJob({ id: 'polled' })] });
  const claim = pollerStore.claimJob.bind(pollerStore);
  pollerStore.claimJob = async (jobId) => {
    entered();
    await gate;
    return claim(jobId);
  };
  const polled = createPoller({
    store: pollerStore,
    process: (jobId) =>
      processJob(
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
