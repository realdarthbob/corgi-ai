import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { parseEnv } from '@/env.schema.ts';

const required = { ANTHROPIC_API_KEY: 'sk-test' };

function failingPaths(source: Record<string, string | undefined>) {
  try {
    parseEnv(source);
  } catch (err) {
    assert.ok(err instanceof z.ZodError);
    return err.issues.map((issue) => issue.path.join('.'));
  }
  assert.fail('expected parseEnv to throw');
}

test('parseEnv applies defaults when only ANTHROPIC_API_KEY is set', () => {
  const env = parseEnv(required);
  assert.equal(env.PORT, 2024);
  assert.equal(env.HOST, '0.0.0.0');
  assert.deepEqual(env.CORS_ORIGINS, ['http://localhost:5173']);
  assert.equal(env.ANTHROPIC_MODEL, 'claude-opus-5-5');
  assert.equal(env.ANTHROPIC_API_KEY, 'sk-test');
  assert.equal(env.LANGSMITH_TRACING, false);
});

test('parseEnv reads a custom PORT', () => {
  assert.equal(parseEnv({ ...required, PORT: '3001' }).PORT, 3001);
});

test('parseEnv splits CORS_ORIGINS, trimming whitespace and dropping empty entries', () => {
  const env = parseEnv({
    ...required,
    CORS_ORIGINS: ' http://localhost:5173 , ,https://corgi.example.com,'
  });
  assert.deepEqual(env.CORS_ORIGINS, ['http://localhost:5173', 'https://corgi.example.com']);
});

test('parseEnv rejects CORS_ORIGINS with no usable entry', () => {
  assert.deepEqual(failingPaths({ ...required, CORS_ORIGINS: ' , ' }), ['CORS_ORIGINS']);
});

test('parseEnv rejects a missing ANTHROPIC_API_KEY', () => {
  assert.deepEqual(failingPaths({}), ['ANTHROPIC_API_KEY']);
});

test('parseEnv rejects a non-numeric PORT', () => {
  assert.deepEqual(failingPaths({ ...required, PORT: 'abc' }), ['PORT']);
});

test('parseEnv rejects out-of-range PORT values', () => {
  assert.deepEqual(failingPaths({ ...required, PORT: '0' }), ['PORT']);
  assert.deepEqual(failingPaths({ ...required, PORT: '65536' }), ['PORT']);
});

test('parseEnv treats empty strings as unset', () => {
  const env = parseEnv({ ...required, PORT: '', HOST: '', ANTHROPIC_MODEL: '' });
  assert.equal(env.PORT, 2024);
  assert.equal(env.HOST, '0.0.0.0');
  assert.equal(env.ANTHROPIC_MODEL, 'claude-opus-5-5');
  assert.deepEqual(failingPaths({ ANTHROPIC_API_KEY: '' }), ['ANTHROPIC_API_KEY']);
});

test('parseEnv requires LANGSMITH_API_KEY when LANGSMITH_TRACING is true', () => {
  assert.deepEqual(failingPaths({ ...required, LANGSMITH_TRACING: 'true' }), ['LANGSMITH_API_KEY']);
  assert.equal(
    parseEnv({ ...required, LANGSMITH_TRACING: 'true', LANGSMITH_API_KEY: 'ls-key' })
      .LANGSMITH_TRACING,
    true
  );
});

test('parseEnv requires LANGSMITH_AGENT_ID and LANGSMITH_AGENT_ENVIRONMENT together', () => {
  assert.deepEqual(failingPaths({ ...required, LANGSMITH_AGENT_ID: 'corgi-agent' }), [
    'LANGSMITH_AGENT_ENVIRONMENT'
  ]);
  assert.deepEqual(failingPaths({ ...required, LANGSMITH_AGENT_ENVIRONMENT: 'local' }), [
    'LANGSMITH_AGENT_ENVIRONMENT'
  ]);
  const env = parseEnv({
    ...required,
    LANGSMITH_AGENT_ID: 'corgi-agent',
    LANGSMITH_AGENT_ENVIRONMENT: 'local'
  });
  assert.equal(env.LANGSMITH_AGENT_ENVIRONMENT, 'local');
});
