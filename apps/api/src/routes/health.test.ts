import { test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { healthResponseSchema } from '@corgi-ai/shared';
import { initApi } from '@/api.ts';
import type { HealthCheckedDatabase } from '@/routes/health.ts';
import { inertDeps } from '@/testing.ts';

const reachable: HealthCheckedDatabase = { ping: () => Promise.resolve() };
const unreachable: HealthCheckedDatabase = {
  ping: async () => {
    throw new Error('connect ECONNREFUSED postgres://corgi:secret@db:5432/corgi_api');
  }
};

async function buildApp(database: HealthCheckedDatabase = reachable) {
  const app = Fastify();
  await initApi(app, { database, ...inertDeps });
  return app;
}

test('GET /api/v1/health returns 200 ok when the database answers', async (t) => {
  const app = await buildApp(reachable);
  t.after(() => app.close());

  const res = await app.inject({ method: 'GET', url: '/api/v1/health' });

  assert.equal(res.statusCode, 200);
  assert.deepEqual(healthResponseSchema.parse(res.json()), { status: 'ok' });
});

test('GET /api/v1/health returns 503 error without details when the database fails', async (t) => {
  const app = await buildApp(unreachable);
  t.after(() => app.close());

  const res = await app.inject({ method: 'GET', url: '/api/v1/health' });

  assert.equal(res.statusCode, 503);
  assert.deepEqual(res.json(), { status: 'error' });
  assert.doesNotMatch(res.body, /ECONNREFUSED|secret|postgres:/);
});

test('GET / returns running status', async (t) => {
  const app = await buildApp();
  t.after(() => app.close());

  const res = await app.inject({ method: 'GET', url: '/' });

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { status: 'Corgi AI server is running smoothly!' });
});

test('unknown route returns 404', async (t) => {
  const app = await buildApp();
  t.after(() => app.close());

  const res = await app.inject({ method: 'GET', url: '/api/v1/nope' });

  assert.equal(res.statusCode, 404);
});
