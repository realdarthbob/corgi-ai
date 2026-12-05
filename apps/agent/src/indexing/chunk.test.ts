import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHUNK_OVERLAP_TOKENS, CHUNK_TOKENS } from '@/constants.ts';
import { chunkMarkdown } from '@/indexing/chunk.ts';
import { countTokens } from '@/indexing/tokens.ts';

const words = (count: number, prefix = 'word') =>
  Array.from({ length: count }, (_, i) => `${prefix}${String(i)}`).join(' ');

const document = [
  '# Biscuit',
  '',
  'Biscuit is a Pembroke Welsh Corgi.',
  '',
  '## Vaccinations',
  '',
  '### Rabies',
  '',
  words(900, 'rabies'),
  '',
  '### Distemper',
  '',
  'Given in June.',
  '',
  '## Diet',
  '',
  'Two meals a day.'
].join('\n');

test('budget constants are about 512 tokens with about 64 overlap', () => {
  assert.equal(CHUNK_TOKENS, 512);
  assert.equal(CHUNK_OVERLAP_TOKENS, 64);
});

test('the same Markdown yields the same chunks', async () => {
  assert.deepEqual(await chunkMarkdown(document), await chunkMarkdown(document));
});

test('empty Markdown yields no chunks', async () => {
  assert.deepEqual(await chunkMarkdown('  \n '), []);
});

test('text without headings is chunked without a prefix', async () => {
  assert.deepEqual(await chunkMarkdown('  Biscuit is a corgi.  '), ['Biscuit is a corgi.']);
});

test('every chunk is within the token budget, prefix included', async () => {
  const chunks = await chunkMarkdown(document);
  assert.ok(chunks.length > 3);
  for (const chunk of chunks) assert.ok(countTokens(chunk) <= CHUNK_TOKENS, chunk.slice(0, 40));
});

test('headings split before paragraphs: no chunk spans two sections', async () => {
  const chunks = await chunkMarkdown(document);
  const diet = chunks.find((chunk) => chunk.includes('Two meals'));
  assert.ok(diet);
  assert.doesNotMatch(diet, /Given in June|rabies0/);
  const distemper = chunks.find((chunk) => chunk.includes('Given in June'));
  assert.ok(distemper);
  assert.doesNotMatch(distemper, /Two meals/);
});

test('a chunk carries the headings of its section', async () => {
  const chunks = await chunkMarkdown(document);
  const rabies = chunks.filter((chunk) => chunk.includes('rabies5'));
  assert.ok(rabies[0]?.startsWith('Biscuit › Vaccinations › Rabies\n\n'));
  assert.ok(chunks.some((c) => c.startsWith('Biscuit › Diet\n\n') && c.includes('Two meals')));
});

test('a long section is split into several chunks that overlap', async () => {
  const chunks = (await chunkMarkdown(document)).filter((c) =>
    c.startsWith('Biscuit › Vaccinations › Rabies')
  );
  assert.ok(chunks.length > 1);
  assert.ok(chunks[0]?.includes('rabies0'));
  assert.ok(chunks.at(-1)?.includes('rabies899'));
});

test('headings inside a code fence are not section boundaries', async () => {
  const chunks = await chunkMarkdown('# Notes\n\n```\n# not a heading\n```\n\nafter');
  assert.equal(chunks.length, 1);
  assert.match(chunks[0] ?? '', /not a heading/);
});

test('long paragraphs split at paragraph boundaries before sentence boundaries', async () => {
  const sentence = (n: number) => `${words(8, `s${String(n)}w`)}.`;
  const paragraph = (n: number) =>
    Array.from({ length: 12 }, (_, i) => sentence(n * 100 + i)).join(' ');
  const paragraphs = [paragraph(1), paragraph(2), paragraph(3)];
  for (const text of paragraphs) assert.ok(countTokens(text) < CHUNK_TOKENS);
  assert.ok(countTokens(`${paragraphs[0] ?? ''}\n\n${paragraphs[1] ?? ''}`) > CHUNK_TOKENS);

  const chunks = await chunkMarkdown(paragraphs.join('\n\n'));
  assert.equal(chunks.length, 3);
  chunks.forEach((chunk, i) => {
    assert.equal(chunk, paragraphs[i]);
  });
});
