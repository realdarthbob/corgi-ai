import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

const index =
  process.argv[2] ?? new URL('../../../../packages/shared/src/index.ts', import.meta.url).pathname;
const shared = await import(pathToFileURL(index).href);
const { corgiPhotoSchema, indexingJobResultSchema, MAX_FILE_BYTES } = shared;
assert.ok(corgiPhotoSchema, 'corgiPhotoSchema is exported');

const vector = Array.from({ length: shared.EMBEDDING_DIMENSIONS }, () => 0.5);
const accepted = {
  kind: 'accepted',
  corgi: { name: 'Biscuit', breed: 'pembroke', birthDate: null, description: '' },
  parsed: { markdown: '# Biscuit', title: null, documentKind: 'other', documentDate: null },
  chunks: [{ chunkIndex: 0, content: 'Biscuit', embedding: vector }]
};
const photo = {
  mimeType: 'image/jpeg',
  contentBase64: Buffer.from('jpeg bytes').toString('base64')
};

assert.ok(indexingJobResultSchema.safeParse(accepted).success, 'accepted without photo is valid');
assert.deepEqual(indexingJobResultSchema.parse({ ...accepted, photo }).photo, photo, 'photo kept');
for (const bad of [
  { ...photo, mimeType: 'image/png' },
  { ...photo, contentBase64: 'not base64!' },
  { ...photo, contentBase64: '' },
  { ...photo, contentBase64: 'A'.repeat(Math.ceil(MAX_FILE_BYTES / 3) * 4 + 4) },
  null
]) {
  assert.equal(indexingJobResultSchema.safeParse({ ...accepted, photo: bad }).success, false);
}
const atLimit =
  'A'.repeat(Math.floor(MAX_FILE_BYTES / 3) * 4) + ['', 'AA==', 'AAA='][MAX_FILE_BYTES % 3];
assert.equal(Buffer.from(atLimit, 'base64').length, MAX_FILE_BYTES);
assert.ok(
  corgiPhotoSchema.safeParse({ ...photo, contentBase64: atLimit }).success,
  'photo at the size limit is valid'
);
const overLimit = Buffer.alloc(MAX_FILE_BYTES + 1).toString('base64');
assert.equal(
  corgiPhotoSchema.safeParse({ ...photo, contentBase64: overLimit }).success,
  false,
  'photo one byte over the limit is refused'
);
const rejected = indexingJobResultSchema.parse({ kind: 'rejected', reason: 'no', photo });
assert.equal('photo' in rejected, false, 'a rejected result carries no photo');
console.log('shared-photo: ok');
