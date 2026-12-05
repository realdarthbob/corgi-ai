import type { ClaimedJob, IndexingJob, JobResult, JobStatus } from '@corgi-ai/shared';
import type { DocumentDao } from '@/dao/document.dao.ts';
import type { JobDao, JobTerminalState } from '@/dao/job.dao.ts';
import type { TransactionRunner } from '@/dao/transaction-runner.ts';
import type { CorgiService } from '@/services/corgi.service.ts';

export type ClaimOutcome =
  { kind: 'claimed'; job: ClaimedJob } | { kind: 'not_claimable' } | { kind: 'not_found' };

export type ResultOutcome =
  | { kind: 'recorded' | 'already_recorded'; job: IndexingJob }
  | { kind: 'not_processing' }
  | { kind: 'not_found' };

export interface JobService {
  get(id: string): Promise<IndexingJob | null>;
  list(query: { status: JobStatus; limit: number }): Promise<IndexingJob[]>;
  claim(id: string): Promise<ClaimOutcome>;
  recordResult(id: string, result: JobResult): Promise<ResultOutcome>;
}

export interface JobServiceDeps {
  transactions: TransactionRunner;
  jobs: JobDao;
  documents: DocumentDao;
  corgis: Pick<CorgiService, 'upsertProfile'>;
  leaseSeconds: number;
  maxAttempts: number;
}

const NEVER_FINISHED = 'Processing never finished.';

export function createJobService(deps: JobServiceDeps): JobService {
  const { jobs, documents } = deps;

  return {
    get: (id) => jobs.get(id),

    async list({ status, limit }) {
      // "pending" means claimable work, which is what the poller asks for. Expired leases at the
      // cap are not claimable, so the poll is where they get moved to failed.
      if (status === 'pending') {
        await jobs.failExhaustedLeases({
          maxAttempts: deps.maxAttempts,
          reason: NEVER_FINISHED
        });
        return jobs.list({
          filter: { kind: 'claimable', maxAttempts: deps.maxAttempts },
          limit
        });
      }
      return jobs.list({ filter: { kind: 'status', status }, limit });
    },

    async claim(id) {
      const claimed = await jobs.claim(id, {
        leaseSeconds: deps.leaseSeconds,
        maxAttempts: deps.maxAttempts
      });
      if (!claimed) {
        await jobs.failExhaustedLeases({
          maxAttempts: deps.maxAttempts,
          reason: NEVER_FINISHED,
          id
        });
        return { kind: (await jobs.get(id)) ? 'not_claimable' : 'not_found' };
      }

      const doc = await documents.get(claimed.documentId);
      if (!doc) throw new Error('Claimed job has no document');
      return {
        kind: 'claimed',
        job: {
          jobId: claimed.id,
          documentId: doc.id,
          filename: doc.filename,
          mimeType: doc.mimeType,
          notes: doc.notes,
          contentBase64: doc.content.toString('base64'),
          attempts: claimed.attempts
        }
      };
    },

    // One transaction: any failure rolls the corgi, chunks, document link and job state all back.
    recordResult: (id, result) =>
      deps.transactions.run(async (tx): Promise<ResultOutcome> => {
        const job = await tx.jobs.lockForResult(id);
        if (!job) return { kind: 'not_found' };
        if (job.status === 'succeeded') return { kind: 'already_recorded', job };
        if (job.status !== 'processing') return { kind: 'not_processing' };

        if (result.kind === 'accepted') {
          const corgi = await deps.corgis.upsertProfile(tx.corgis, result.corgi);
          await tx.documents.insertChunks({
            documentId: job.documentId,
            corgiId: corgi.id,
            chunks: result.chunks
          });
          await tx.documents.recordParsed(job.documentId, {
            corgiId: corgi.id,
            parsed: result.parsed
          });
          const finished = await tx.jobs.finish(id, {
            status: 'succeeded',
            outcome: 'accepted',
            reason: null,
            corgiId: corgi.id
          });
          return { kind: 'recorded', job: finished };
        }

        const terminal: JobTerminalState =
          result.kind === 'rejected'
            ? { status: 'succeeded', outcome: 'rejected', reason: result.reason }
            : { status: 'failed', outcome: null, reason: result.reason };
        return { kind: 'recorded', job: await tx.jobs.finish(id, terminal) };
      })
  };
}
