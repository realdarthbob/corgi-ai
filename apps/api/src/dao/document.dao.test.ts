import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EMBEDDING_DIMENSIONS } from '@corgi-ai/shared';
import { createDocumentDao } from '@/dao/document.dao.ts';
import { createTestDatabase, vectorOf } from '@/testing.ts';

async function setup(t: Parameters<typeof createTestDatabase>[0]) {
  const { client } = await createTestDatabase(t);
  const documents = createDocumentDao(client);
  const corgi = await client.query<{ id: string }>(
    "INSERT INTO corgis (name, normalized_name) VALUES ('Biscuit', 'biscuit') RETURNING id"
  );
  const corgiId = corgi.rows[0]?.id;
  assert.ok(corgiId);
  const documentId = await documents.insert({
    filename: 'a.bin',
    mimeType: 'application/pdf',
    byteSize: 6,
    content: Buffer.from([0x00, 0xff, 0x10, 0x80, 0x25, 0x50]),
    notes: null
  });
  return { client, documents, corgiId, documentId };
}

test('the original bytes come back as a Buffer', async (t) => {
  const { documents, documentId } = await setup(t);

  const stored = await documents.get(documentId);

  assert.ok(stored);
  assert.ok(Buffer.isBuffer(stored.content));
  assert.deepEqual(stored.content, Buffer.from([0x00, 0xff, 0x10, 0x80, 0x25, 0x50]));
});

test('a 1024-float embedding is stored and a wrong dimension is refused', async (t) => {
  const { client, documents, corgiId, documentId } = await setup(t);

  await documents.insertChunks({
    documentId,
    corgiId,
    chunks: [{ chunkIndex: 0, content: 'c', embedding: vectorOf(EMBEDDING_DIMENSIONS) }]
  });
  const stored = await client.query<{ dims: number }>(
    'SELECT vector_dims(embedding) AS dims FROM document_chunks'
  );
  assert.deepEqual(stored.rows, [{ dims: EMBEDDING_DIMENSIONS }]);

  await assert.rejects(
    documents.insertChunks({
      documentId,
      corgiId,
      chunks: [{ chunkIndex: 1, content: 'd', embedding: vectorOf(3) }]
    })
  );
});

test('insertChunks pairs each chunk index with its content for the document and corgi', async (t) => {
  const { client, documents, corgiId, documentId } = await setup(t);

  await documents.insertChunks({
    documentId,
    corgiId,
    chunks: [
      { chunkIndex: 0, content: 'first', embedding: vectorOf(EMBEDDING_DIMENSIONS) },
      { chunkIndex: 1, content: 'second', embedding: vectorOf(EMBEDDING_DIMENSIONS) }
    ]
  });

  const stored = await client.query(
    'SELECT document_id, corgi_id, chunk_index, content FROM document_chunks ORDER BY chunk_index'
  );
  assert.deepEqual(stored.rows, [
    { document_id: documentId, corgi_id: corgiId, chunk_index: 0, content: 'first' },
    { document_id: documentId, corgi_id: corgiId, chunk_index: 1, content: 'second' }
  ]);
});

test('recordParsed writes every parsed column to the document row', async (t) => {
  const { client, documents, corgiId, documentId } = await setup(t);

  await documents.recordParsed(documentId, {
    corgiId,
    parsed: {
      markdown: 'the markdown',
      title: 'The title',
      documentKind: 'other',
      documentDate: '2024-03-01'
    }
  });

  const raw = await client.query(
    'SELECT corgi_id, parsed_markdown, title, document_kind, document_date::text AS document_date FROM documents'
  );
  assert.deepEqual(raw.rows, [
    {
      corgi_id: corgiId,
      parsed_markdown: 'the markdown',
      title: 'The title',
      document_kind: 'other',
      document_date: '2024-03-01'
    }
  ]);
});
