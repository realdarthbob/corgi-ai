import type { IndexingJobStatus, JobStatus } from '@corgi-ai/shared';

interface DocumentProgress {
  status: IndexingJobStatus;
  attempts: number;
}

export class JobStatusRules {
  static derive(
    documents: DocumentProgress[],
    maxAttempts: number
  ): { status: JobStatus; documentCount: number; succeededCount: number } {
    const documentCount = documents.length;
    const succeededCount = documents.filter((d) => d.status === 'succeeded').length;
    const exhaustedCount = documents.filter(
      (d) => d.status === 'failed' && d.attempts >= maxAttempts
    ).length;
    let status: JobStatus;
    if (succeededCount + exhaustedCount < documentCount) status = 'processing';
    else if (exhaustedCount === 0) status = 'succeeded';
    else if (succeededCount === 0) status = 'failed';
    else status = 'partially_completed';
    return { status, documentCount, succeededCount };
  }
}
