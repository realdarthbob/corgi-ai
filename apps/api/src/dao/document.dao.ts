import { toSql } from 'pgvector';
import type { CorgiDocument, DocumentKind } from '@corgi-ai/shared';
import type { Queryable } from '@/db/queryable.ts';
import { corgiDocumentRowSchema, documentRowSchema } from '@/db/schemas/documents.ts';

export interface NewDocument {
  filename: string;
  mimeType: string;
  byteSize: number;
  content: Buffer;
  notes: string | null;
}

export interface StoredDocument {
  id: string;
  filename: string;
  mimeType: string;
  notes: string | null;
  content: Buffer;
}

export interface NewChunk {
  chunkIndex: number;
  content: string;
  embedding: number[];
}

export interface ParsedFields {
  markdown: string;
  title: string | null;
  documentKind: DocumentKind;
  documentDate: string | null;
}

export interface DocumentDao {
  insert(document: NewDocument): Promise<string>;
  get(id: string): Promise<StoredDocument | null>;
  insertChunks(chunks: { documentId: string; corgiId: string; chunks: NewChunk[] }): Promise<void>;
  recordParsed(id: string, update: { corgiId: string; parsed: ParsedFields }): Promise<void>;
  listForCorgi(corgiId: string): Promise<CorgiDocument[]>;
}

const COLUMNS =
  'id, corgi_id, filename, mime_type, byte_size, content, parsed_markdown, title, document_kind, document_date::text AS document_date, notes, submitted_at';

export function createDocumentDao(q: Queryable): DocumentDao {
  return {
    async insert(document) {
      const { rows } = await q.query(
        `INSERT INTO documents (filename, mime_type, byte_size, content, notes)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id`,
        [document.filename, document.mimeType, document.byteSize, document.content, document.notes]
      );
      const row = rows[0];
      if (!row) throw new Error('Document insert returned no row');
      return documentRowSchema.pick({ id: true }).parse(row).id;
    },

    async get(id) {
      const { rows } = await q.query(`SELECT ${COLUMNS} FROM documents WHERE id = $1`, [id]);
      const raw = rows[0];
      if (!raw) return null;
      const row = documentRowSchema.parse(raw);
      return {
        id: row.id,
        filename: row.filename,
        mimeType: row.mime_type,
        notes: row.notes,
        content: row.content
      };
    },

    async insertChunks({ documentId, corgiId, chunks }) {
      const values = chunks
        .map((_, i) => {
          const n = i * 5;
          return `($${String(n + 1)}, $${String(n + 2)}, $${String(n + 3)}, $${String(n + 4)}, $${String(n + 5)})`;
        })
        .join(', ');
      await q.query(
        `INSERT INTO document_chunks (document_id, corgi_id, chunk_index, content, embedding) VALUES ${values}`,
        chunks.flatMap((chunk) => [
          documentId,
          corgiId,
          chunk.chunkIndex,
          chunk.content,
          toSql(chunk.embedding)
        ])
      );
    },

    async recordParsed(id, { corgiId, parsed }) {
      await q.query(
        `UPDATE documents
         SET corgi_id = $2, parsed_markdown = $3, title = $4, document_kind = $5, document_date = $6
         WHERE id = $1`,
        [id, corgiId, parsed.markdown, parsed.title, parsed.documentKind, parsed.documentDate]
      );
    },

    async listForCorgi(corgiId) {
      const { rows } = await q.query(
        `SELECT id, filename, mime_type, title, document_kind, document_date::text AS document_date,
                submitted_at
         FROM documents WHERE corgi_id = $1 ORDER BY submitted_at DESC, id DESC`,
        [corgiId]
      );
      return rows.map((raw) => {
        const row = corgiDocumentRowSchema.parse(raw);
        return {
          documentId: row.id,
          filename: row.filename,
          mimeType: row.mime_type,
          title: row.title,
          documentKind: row.document_kind,
          documentDate: row.document_date,
          submittedAt: row.submitted_at.toISOString()
        };
      });
    }
  };
}
