import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { parseEnv } from '@/env.schema.ts';

const required = { DATABASE_URL: 'postgres://corgi:corgi@localhost:5432/corgi_api' };

function failingPaths(source: Record<string, string | undefined>) {
  try {
    parseEnv(source);
  } catch (err) {
    assert.ok(err instanceof z.ZodError);
    return err.issues.map((issue) => issue.path.join('.'));
  }
  assert.fail('expected parseEnv to throw');
}

test('parseEnv applies defaults when only DATABASE_URL is set', () => {
  assert.deepEqual(parseEnv(required), { PORT: 3000, HOST: '0.0.0.0', ...required });
});

test('parseEnv reads PORT and HOST', () => {
  assert.deepEqual(parseEnv({ ...required, PORT: '4000', HOST: '127.0.0.1' }), {
    PORT: 4000,
    HOST: '127.0.0.1',
    ...required
  });
});

test('parseEnv accepts the postgresql: scheme', () => {
  const url = 'postgresql://corgi:corgi@localhost:5432/corgi_api';
  assert.equal(parseEnv({ DATABASE_URL: url }).DATABASE_URL, url);
});

test('parseEnv rejects an invalid PORT', () => {
  assert.deepEqual(failingPaths({ ...required, PORT: 'abc' }), ['PORT']);
  assert.deepEqual(failingPaths({ ...required, PORT: '70000' }), ['PORT']);
});

test('parseEnv rejects a missing DATABASE_URL', () => {
  assert.deepEqual(failingPaths({}), ['DATABASE_URL']);
});

test('parseEnv rejects a non-PostgreSQL DATABASE_URL', () => {
  assert.deepEqual(failingPaths({ DATABASE_URL: 'mysql://localhost/corgi_api' }), ['DATABASE_URL']);
});
