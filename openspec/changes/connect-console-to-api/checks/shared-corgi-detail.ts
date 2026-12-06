import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

const index =
  process.argv[2] ?? new URL('../../../../packages/shared/src/index.ts', import.meta.url).pathname;
const shared = await import(pathToFileURL(index).href);
const { corgiDetailSchema, corgiDocumentSchema, CorgiImages } = shared;
assert.ok(corgiDocumentSchema, 'corgiDocumentSchema is exported');
assert.equal(CorgiImages.path('abc'), '/api/v1/corgis/abc/image');

const document = {
  documentId: 'doc-1',
  filename: 'bio.pdf',
  mimeType: 'application/pdf',
  title: null,
  documentKind: null,
  documentDate: null,
  submittedAt: '2026-11-01T10:00:00.000Z'
};
const corgi = {
  id: 'corgi-1',
  name: 'Biscuit',
  breed: null,
  birthDate: null,
  description: '',
  createdAt: '2026-11-01T10:00:00.000Z',
  updatedAt: '2026-11-01T10:00:00.000Z',
  imageUrl: null,
  documents: [document]
};

assert.ok(corgiDetailSchema.safeParse(corgi).success, 'no image, one document');
assert.ok(corgiDetailSchema.safeParse({ ...corgi, documents: [] }).success, 'no documents');
assert.ok(
  corgiDetailSchema.safeParse({ ...corgi, imageUrl: '/api/v1/corgis/corgi-1/image' }).success,
  'own image path'
);
for (const imageUrl of [
  'https://images.example.com/w.jpg',
  '/api/v1/corgis/corgi-2/image',
  '/api/v1/corgis/corgi-1/image/x'
]) {
  assert.equal(corgiDetailSchema.safeParse({ ...corgi, imageUrl }).success, false, imageUrl);
}
const { documents: _omitted, ...withoutDocuments } = corgi;
assert.equal(corgiDetailSchema.safeParse(withoutDocuments).success, false, 'documents required');
assert.equal(
  corgiDetailSchema.safeParse({ ...corgi, documents: [{ ...document, documentKind: 'letter' }] })
    .success,
  false,
  'document kind from the shared set'
);
console.log('shared-corgi-detail: ok');
