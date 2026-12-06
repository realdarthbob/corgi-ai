import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { MemorySaver } from '@langchain/langgraph';
import { FakeListChatModel } from '@langchain/core/utils/testing';
import { corgiAgentStateSchema } from '@corgi-ai/shared';
import { AIMessage, HumanMessage, type BaseMessage } from '@langchain/core/messages';
import { fakeDeps } from '@/indexing/testing.ts';
import { CorgiState, createCorgiGraph, notUnderstood, routingDecision } from '@/graph.ts';

const run = promisify(execFile);

test('createCorgiGraph builds with a fake chat model and no environment', () => {
  const graph = createCorgiGraph(new FakeListChatModel({ responses: ['unused'] }), fakeDeps());
  assert.ok(typeof graph.invoke === 'function');
});

test('importing graph.ts neither reads the environment nor exits the process', async () => {
  // A child process, because env.ts would call process.exit(1) in this one if it were imported.
  const { stdout } = await run(
    process.execPath,
    [
      '--import',
      'tsx',
      '--input-type=module',
      '-e',
      "await import('@/graph.ts'); process.stdout.write('imported');"
    ],
    {
      env: Object.fromEntries(
        Object.entries(process.env).filter(([k]) => k !== 'ANTHROPIC_API_KEY')
      )
    }
  );
  assert.equal(stdout, 'imported');
});

test('the top-level state holds only messages and the shared contract fields', () => {
  const allowed = new Set(['messages', ...Object.keys(corgiAgentStateSchema.shape)]);
  const extra = Object.keys(CorgiState.fields).filter((key) => !allowed.has(key));
  assert.deepEqual(
    extra,
    [],
    `CorgiState has fields missing from corgiAgentStateSchema in packages/shared: ${extra.join(', ')}`
  );
});

// FakeListChatModel.withStructuredOutput ignores its schema and JSON.parses the next response,
// so the response text is the classifier's structured output.
const classifying = (intent: string) =>
  new FakeListChatModel({ responses: [JSON.stringify({ intent })] });

const nodesThatRan = async (intent: string, text: string) => {
  const graph = createCorgiGraph(classifying(intent), fakeDeps());
  const ran: string[] = [];
  const stream = await graph.stream(
    { messages: [new HumanMessage(text)] },
    { streamMode: 'updates' }
  );
  for await (const update of stream) ran.push(...Object.keys(update));
  return ran;
};

test('an indexing intent is routed to the indexing branch', async () => {
  const ran = await nodesThatRan('indexing', 'save this vet report');
  assert.deepEqual(ran, ['router', 'indexing']);
});

test('a search intent is routed to the search branch', async () => {
  const ran = await nodesThatRan('search', 'when was Biscuit vaccinated?');
  assert.deepEqual(ran, ['router', 'search']);
});

test('the chosen intent is readable from the result state', async () => {
  const result = await createCorgiGraph(classifying('search'), fakeDeps()).invoke({
    messages: [new HumanMessage('when was Biscuit vaccinated?')]
  });
  assert.equal(result.intent, 'search');
});

test('the router records the intent and contributes no message', async () => {
  for (const intent of ['indexing', 'search']) {
    const graph = createCorgiGraph(classifying(intent), fakeDeps());
    const input = { messages: [new HumanMessage('hello')] };

    const updates: Record<string, Record<string, unknown> | undefined>[] = [];
    for await (const update of await graph.stream(input, { streamMode: 'updates' })) {
      updates.push(update);
    }
    const routerUpdate = updates.find((update) => 'router' in update)?.router;
    assert.deepEqual(Object.keys(routerUpdate ?? {}), ['intent'], `router update for ${intent}`);

    const replies = (await graph.invoke(input)).messages.filter((message) =>
      AIMessage.isInstance(message)
    );
    assert.equal(replies.length, 1, `exactly one assistant message for ${intent}`);
  }
});

test('an unroutable classifier answer ends with one not-understood reply and does not fail', async () => {
  const messages = await reply('gossip', 'hello');
  assert.equal(messages.length, 2);
  assert.ok(HumanMessage.isInstance(messages[0]));
  assert.ok(AIMessage.isInstance(messages[1]));
  assert.match(messages[1].text, /did not understand/);
});

test('a stale intent from an earlier turn does not decide the route of an unroutable turn', async () => {
  const model = new FakeListChatModel({
    responses: [JSON.stringify({ intent: 'indexing' }), JSON.stringify({ intent: 'gossip' })]
  });
  const graph = createCorgiGraph(model, fakeDeps(), new MemorySaver());
  const config = { configurable: { thread_id: 'multi-turn' } };

  await graph.invoke({ messages: [new HumanMessage('save this vet report')] }, config);

  const ran: string[] = [];
  const stream = await graph.stream(
    { messages: [new HumanMessage('hello')] },
    {
      ...config,
      streamMode: 'updates'
    }
  );
  for await (const update of stream) ran.push(...Object.keys(update));

  assert.deepEqual(ran, ['router', 'fallback']);
  const values = (await graph.getState(config)).values as {
    intent?: string;
    messages: BaseMessage[];
  };
  assert.equal(values.intent, undefined);
  assert.match(values.messages.at(-1)?.text ?? '', /did not understand/);
});

test('the routing fallback sends a state with no intent to the not-understood reply', async () => {
  const state = {
    messages: [new HumanMessage('hi')],
    intent: undefined,
    indexingResults: undefined
  };
  assert.equal(routingDecision(state, {}), 'fallback');

  const [reply] = notUnderstood().messages;
  assert.ok(AIMessage.isInstance(reply));
  assert.match(reply.text, /did not understand/);
});

const reply = async (intent: string, text: string) => {
  const result = await createCorgiGraph(classifying(intent), fakeDeps()).invoke({
    messages: [new HumanMessage(text)]
  });
  return result.messages;
};

test('an indexing run with no document ends with exactly one request to submit it', async () => {
  const messages = await reply('indexing', 'save this vet report');
  assert.equal(messages.length, 2);
  assert.ok(HumanMessage.isInstance(messages[0]));
  assert.ok(AIMessage.isInstance(messages[1]));
  assert.match(messages[1].text, /submit your documents/);
});

test('a search run ends with the human message and exactly one not-implemented reply', async () => {
  const messages = await reply('search', 'when was Biscuit vaccinated?');
  assert.equal(messages.length, 2);
  assert.ok(HumanMessage.isInstance(messages[0]));
  assert.ok(AIMessage.isInstance(messages[1]));
  assert.match(messages[1].text, /search logic is not implemented yet/);
});
