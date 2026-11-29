import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { MemorySaver } from '@langchain/langgraph';
import { HTTPException } from 'hono/http-exception';
import { createPostgresThreadSaver } from '@/persistence/threads.ts';

async function setup(t: test.TestContext) {
  const client = new PGlite();
  t.after(() => client.close());
  const checkpointer = new MemorySaver();
  const deleted: string[] = [];
  checkpointer.deleteThread = async (id) => {
    deleted.push(id);
  };
  const threads = createPostgresThreadSaver(client, checkpointer);
  await threads.setup();
  return { threads, deleted, client };
}

async function collect<T>(iterable: AsyncIterable<T>) {
  const items: T[] = [];
  for await (const item of iterable) items.push(item);
  return items;
}

test('put stores a thread that get returns', async (t) => {
  const { threads } = await setup(t);
  const id = randomUUID();

  await threads.set(id, { kind: 'put', metadata: { owner: 'ada' } });
  const thread = await threads.get(id);

  assert.equal(thread.thread_id, id);
  assert.deepEqual(thread.metadata, { owner: 'ada' });
});

test('put replaces metadata, patch merges it', async (t) => {
  const { threads } = await setup(t);
  const id = randomUUID();

  await threads.set(id, { kind: 'put', metadata: { owner: 'ada', topic: 'vet' } });
  await threads.set(id, { kind: 'put', metadata: { owner: 'bob' } });
  assert.deepEqual((await threads.get(id)).metadata, { owner: 'bob' });

  const patched = await threads.set(id, { kind: 'patch', metadata: { graph_id: 'corgi' } });
  assert.deepEqual(patched.metadata, { owner: 'bob', graph_id: 'corgi' });
});

test('patch creates a missing thread', async (t) => {
  const { threads } = await setup(t);
  const id = randomUUID();

  await threads.set(id, { kind: 'patch', metadata: { graph_id: 'corgi' } });

  assert.deepEqual((await threads.get(id)).metadata, { graph_id: 'corgi' });
});

test('get of a missing thread throws a 404 HTTPException', async (t) => {
  const { threads } = await setup(t);

  await assert.rejects(
    threads.get(randomUUID()),
    (err) => err instanceof HTTPException && err.status === 404
  );
});

test('delete removes the thread and its checkpoints', async (t) => {
  const { threads, deleted } = await setup(t);
  const id = randomUUID();
  await threads.set(id, { kind: 'put' });

  await threads.delete(id);

  assert.deepEqual(deleted, [id]);
  await assert.rejects(threads.get(id), HTTPException);
});

test('search filters by metadata, sorts and reports the total', async (t) => {
  const { threads, client } = await setup(t);
  const [a, b, c] = [randomUUID(), randomUUID(), randomUUID()];
  await threads.set(a, { kind: 'put', metadata: { owner: 'ada' } });
  await threads.set(b, { kind: 'put', metadata: { owner: 'bob' } });
  await threads.set(c, { kind: 'put', metadata: { owner: 'ada', topic: 'vet' } });
  // Space the creation times apart. Three inserts this fast share a `created_at`, and
  // the query then tie-breaks on the random `thread_id`, so without this the expected
  // creation order below would only hold by chance.
  for (const [index, id] of [a, b, c].entries()) {
    await client.query(`UPDATE agent_threads SET created_at = $1 WHERE thread_id = $2`, [
      new Date(Date.UTC(2026, 0, 1, 0, 0, index)),
      id
    ]);
  }
  // Make the update order explicit, independent of clock resolution
  await threads.set(a, { kind: 'patch', metadata: { touched: true } });

  const page = await collect(
    threads.search({
      metadata: { owner: 'ada' },
      limit: 1,
      offset: 0,
      sortBy: 'updated_at',
      sortOrder: 'desc'
    })
  );

  assert.equal(page.length, 1);
  assert.equal(page[0]?.thread.thread_id, a);
  assert.equal(page[0].total, 2);

  const all = await collect(
    threads.search({ limit: 10, offset: 0, sortBy: 'created_at', sortOrder: 'asc' })
  );
  assert.deepEqual(
    all.map((item) => item.thread.thread_id),
    [a, b, c]
  );
});

test('setup runs repeatedly without touching existing threads', async (t) => {
  const { threads } = await setup(t);
  const id = randomUUID();
  await threads.set(id, { kind: 'put', metadata: { owner: 'ada' } });

  await threads.setup();

  assert.deepEqual((await threads.get(id)).metadata, { owner: 'ada' });
});
