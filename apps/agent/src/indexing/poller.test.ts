import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createPoller } from '@/indexing/poller.ts';
import { downStore, fakeStore, indexingJob } from '@/indexing/testing.ts';

const INTERVAL = 1000;

const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

const tickOnce = async (ms = INTERVAL) => {
  mock.timers.tick(ms);
  await settle();
};

const withTimers = async (body: () => Promise<void>) => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    await body();
  } finally {
    mock.timers.reset();
  }
};

test('a pending job is processed on a tick', () =>
  withTimers(async () => {
    const processed: string[] = [];
    const poller = createPoller({
      store: fakeStore({ pending: [indexingJob({ id: 'a' }), indexingJob({ id: 'b' })] }),
      process: (id) => {
        processed.push(id);
        return Promise.resolve();
      },
      intervalMs: INTERVAL
    });
    poller.start();
    assert.deepEqual(processed, []);
    await tickOnce();
    assert.deepEqual(processed, ['a', 'b']);
    await poller.stop();
  }));

test('nothing pending does nothing and keeps polling', () =>
  withTimers(async () => {
    let lists = 0;
    const store = fakeStore({
      list: () => {
        lists++;
        return { ok: true, value: [] };
      }
    });
    const process = mock.fn(() => Promise.resolve());
    const poller = createPoller({ store, process, intervalMs: INTERVAL });
    poller.start();
    await tickOnce();
    await tickOnce();
    assert.equal(lists, 2);
    assert.equal(process.mock.callCount(), 0);
    await poller.stop();
  }));

test('a refused claim is normal and the next job is still processed', () =>
  withTimers(async () => {
    const seen: string[] = [];
    const poller = createPoller({
      store: fakeStore({ pending: [indexingJob({ id: 'a' }), indexingJob({ id: 'b' })] }),
      process: (id) => {
        seen.push(id);
        return Promise.resolve({ kind: 'not_claimed', indexingJobId: id, failure: 'conflict' });
      },
      intervalMs: INTERVAL
    });
    poller.start();
    await tickOnce();
    assert.deepEqual(seen, ['a', 'b']);
    await poller.stop();
  }));

test('an unreachable API is logged, survived, and work resumes once it recovers', () =>
  withTimers(async () => {
    let up = false;
    const logs: string[] = [];
    const processed: string[] = [];
    const store = fakeStore({
      list: () =>
        up
          ? { ok: true, value: [indexingJob({ id: 'late' })] }
          : { ok: false, failure: 'unavailable' }
    });
    const poller = createPoller({
      store,
      process: (id) => {
        processed.push(id);
        return Promise.resolve();
      },
      intervalMs: INTERVAL,
      log: (message) => logs.push(message)
    });
    poller.start();
    await tickOnce();
    assert.equal(logs.length, 1);
    assert.deepEqual(processed, []);
    up = true;
    await tickOnce();
    assert.deepEqual(processed, ['late']);
    await poller.stop();
  }));

test('a store that is down for every call never throws out of the poller', () =>
  withTimers(async () => {
    const poller = createPoller({
      store: downStore(),
      process: () => Promise.resolve(),
      intervalMs: INTERVAL
    });
    poller.start();
    await tickOnce();
    await tickOnce();
    await poller.stop();
  }));

test('a process that throws does not stop the loop', () =>
  withTimers(async () => {
    const seen: string[] = [];
    const poller = createPoller({
      store: fakeStore({ pending: [indexingJob({ id: 'a' }), indexingJob({ id: 'b' })] }),
      process: (id) => {
        seen.push(id);
        return id === 'a' ? Promise.reject(new Error('boom')) : Promise.resolve();
      },
      intervalMs: INTERVAL,
      log: () => undefined
    });
    poller.start();
    await tickOnce();
    assert.deepEqual(seen, ['a', 'b']);
    await poller.stop();
  }));

test('stop mid-tick waits for the job in flight and starts no further work', () =>
  withTimers(async () => {
    const seen: string[] = [];
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const poller = createPoller({
      store: fakeStore({ pending: [indexingJob({ id: 'a' }), indexingJob({ id: 'b' })] }),
      process: async (id) => {
        seen.push(id);
        await gate;
      },
      intervalMs: INTERVAL
    });
    poller.start();
    await tickOnce();
    assert.deepEqual(seen, ['a']);

    let stopped = false;
    const stopping = poller.stop().then(() => {
      stopped = true;
    });
    await settle();
    assert.equal(stopped, false);

    release();
    await stopping;
    assert.deepEqual(seen, ['a']);

    await tickOnce(INTERVAL * 5);
    assert.deepEqual(seen, ['a']);
  }));

test('starting and stopping leaves no timer pending', () =>
  withTimers(async () => {
    const poller = createPoller({
      store: fakeStore(),
      process: () => Promise.resolve(),
      intervalMs: INTERVAL
    });
    poller.start();
    await poller.stop();
    await tickOnce(INTERVAL * 3);
    await poller.stop();
  }));

const NOW = Date.parse('2026-06-01T12:00:00.000Z');
const GRACE = 60_000;

const withClock = async (body: () => Promise<void>) => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: NOW });
  try {
    await body();
  } finally {
    mock.timers.reset();
  }
};

test('a job younger than the grace period is skipped, then processed once it has aged', () =>
  withClock(async () => {
    const processed: string[] = [];
    const poller = createPoller({
      store: fakeStore({
        pending: [indexingJob({ id: 'young', createdAt: new Date(NOW - 10_000).toISOString() })]
      }),
      process: (id) => {
        processed.push(id);
        return Promise.resolve();
      },
      intervalMs: INTERVAL,
      graceMs: GRACE
    });
    poller.start();
    await tickOnce();
    assert.deepEqual(processed, []);
    await tickOnce(GRACE);
    assert.deepEqual(processed, ['young']);
    await poller.stop();
  }));

test('an old job is processed alongside a skipped young one', () =>
  withClock(async () => {
    const processed: string[] = [];
    const poller = createPoller({
      store: fakeStore({
        pending: [
          indexingJob({ id: 'young', createdAt: new Date(NOW - 1_000).toISOString() }),
          indexingJob({ id: 'old', createdAt: new Date(NOW - GRACE * 2).toISOString() })
        ]
      }),
      process: (id) => {
        processed.push(id);
        return Promise.resolve();
      },
      intervalMs: INTERVAL,
      graceMs: GRACE
    });
    poller.start();
    await tickOnce();
    assert.deepEqual(processed, ['old']);
    await poller.stop();
  }));
