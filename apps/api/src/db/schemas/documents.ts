import { z } from 'zod';
import { documentKindSchema } from '@corgi-ai/shared';

export const documentRowSchema = z.object({
  id: z.string(),
  corgi_id: z.string().nullable(),
  filename: z.string(),
  mime_type: z.string(),
  byte_size: z.number().int(),
  content: z.instanceof(Uint8Array).transform((bytes) => Buffer.from(bytes)),
  parsed_markdown: z.string().nullable(),
  title: z.string().nullable(),
  document_kind: documentKindSchema.nullable(),
  document_date: z.string().nullable(),
  notes: z.string().nullable(),
  submitted_at: z.date()
});

export const corgiDocumentRowSchema = documentRowSchema.pick({
  id: true,
  filename: true,
  mime_type: true,
  title: true,
  document_kind: true,
  document_date: true,
  submitted_at: true
});

export type DocumentRow = z.infer<typeof documentRowSchema>;
