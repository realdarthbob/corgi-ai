import type { DocumentSubmissionResponse } from '@corgi-ai/shared';
import type { TransactionRunner } from '@/dao/transaction-runner.ts';
import { SUPPORTED_MIME_TYPES, isSupportedMimeType, resolveMimeType } from '@/utils/mime.ts';

export const MAX_FILE_BYTES = 10 * 1024 * 1024;

export interface DocumentSubmission {
  filename: string;
  declaredMimeType: string;
  content: Buffer;
  notes: string | null;
}

export type SubmitOutcome =
  | { kind: 'submitted'; ids: DocumentSubmissionResponse }
  | { kind: 'unsupported_type'; supported: readonly string[] }
  | { kind: 'too_large'; maxBytes: number };

export interface DocumentService {
  submit(submission: DocumentSubmission): Promise<SubmitOutcome>;
}

export function createDocumentService(deps: { transactions: TransactionRunner }): DocumentService {
  return {
    async submit(submission) {
      const mimeType = resolveMimeType(submission.filename, submission.declaredMimeType);
      if (!isSupportedMimeType(mimeType)) {
        return { kind: 'unsupported_type', supported: SUPPORTED_MIME_TYPES };
      }
      if (submission.content.byteLength > MAX_FILE_BYTES) {
        return { kind: 'too_large', maxBytes: MAX_FILE_BYTES };
      }

      // One transaction, so a document never exists without the job that will process it.
      const ids = await deps.transactions.run(async ({ documents, jobs }) => {
        const documentId = await documents.insert({
          filename: submission.filename,
          mimeType,
          byteSize: submission.content.byteLength,
          content: submission.content,
          notes: submission.notes
        });
        const jobId = await jobs.insert(documentId);
        return { documentId, jobId };
      });
      return { kind: 'submitted', ids };
    }
  };
}
