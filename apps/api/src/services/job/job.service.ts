import {
  MAX_FILE_BYTES,
  MAX_FILES_PER_JOB,
  MimeTypes,
  SUPPORTED_MIME_TYPES,
  type JobDetail,
  type JobListQuery,
  type JobPageResponse,
  type JobSubmissionMetadata,
  type JobSubmissionResponse
} from '@corgi-ai/shared';
import type { JobDao } from '@/dao/job.dao.ts';
import type { TransactionRunner } from '@/dao/transaction-runner.ts';

export interface SubmittedFile {
  filename: string;
  declaredMimeType: string;
  content: Buffer;
}

export interface JobSubmission {
  metadata: JobSubmissionMetadata;
  files: SubmittedFile[];
}

export interface InvalidFile {
  filename: string;
  problem: 'unsupported_type' | 'too_large';
}

export type SubmitOutcome =
  | { kind: 'submitted'; response: JobSubmissionResponse }
  | { kind: 'invalid_files'; files: InvalidFile[]; supported: readonly string[] }
  | { kind: 'invalid_request'; reason: string };

export interface JobService {
  submit(submission: JobSubmission): Promise<SubmitOutcome>;
  list(query: JobListQuery): Promise<JobPageResponse>;
  get(id: string): Promise<JobDetail | null>;
}

export class DefaultJobService implements JobService {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly jobs: JobDao,
    private readonly maxAttempts: number
  ) {}

  async submit({ metadata, files }: JobSubmission): Promise<SubmitOutcome> {
    if (files.length === 0) return { kind: 'invalid_request', reason: 'A job needs a file' };
    if (files.length > MAX_FILES_PER_JOB) {
      return {
        kind: 'invalid_request',
        reason: `A job takes at most ${String(MAX_FILES_PER_JOB)} files`
      };
    }
    if (metadata.hints.length > files.length) {
      return { kind: 'invalid_request', reason: 'There are more hints than files' };
    }

    const resolved = files.map((file) => ({
      file,
      mimeType: MimeTypes.resolve(file.filename, file.declaredMimeType)
    }));
    const invalid: InvalidFile[] = [];
    for (const { file, mimeType } of resolved) {
      if (!MimeTypes.isSupported(mimeType)) {
        invalid.push({ filename: file.filename, problem: 'unsupported_type' });
      } else if (file.content.byteLength > MAX_FILE_BYTES) {
        invalid.push({ filename: file.filename, problem: 'too_large' });
      }
    }
    if (invalid.length > 0) {
      return { kind: 'invalid_files', files: invalid, supported: SUPPORTED_MIME_TYPES };
    }

    // One transaction, so a document never exists without the job and indexing job that will
    // process it.
    const response = await this.transactions.run(async ({ jobs, documents, indexingJobs }) => {
      const jobId = await jobs.insert({ name: metadata.name, notes: metadata.notes });
      const documentIds: string[] = [];
      for (const [position, { file, mimeType }] of resolved.entries()) {
        const documentId = await documents.insert({
          filename: file.filename,
          mimeType,
          byteSize: file.content.byteLength,
          content: file.content,
          notes: metadata.hints[position] ?? null
        });
        await indexingJobs.insert({ documentId, jobId, position });
        documentIds.push(documentId);
      }
      return { jobId, documentIds };
    });
    return { kind: 'submitted', response };
  }

  async list(query: JobListQuery): Promise<JobPageResponse> {
    const { items, total } = await this.jobs.list({ ...query, maxAttempts: this.maxAttempts });
    return { items, total, page: query.page, pageSize: query.pageSize };
  }

  get(id: string) {
    return this.jobs.get(id, this.maxAttempts);
  }
}
