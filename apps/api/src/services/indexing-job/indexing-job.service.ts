import type {
  ClaimedIndexingJob,
  IndexingJob,
  IndexingJobResult,
  IndexingJobStatus
} from '@corgi-ai/shared';
import type { DocumentDao } from '@/dao/document.dao.ts';
import type { IndexingJobDao, IndexingJobTerminalState } from '@/dao/indexing-job.dao.ts';
import type { JobDao } from '@/dao/job.dao.ts';
import type { TransactionRunner } from '@/dao/transaction-runner.ts';
import type { CorgiService } from '@/services/corgi/corgi.service.ts';
import type { ImageStore } from '@/storage/image-store.ts';

export type ClaimOutcome =
  { kind: 'claimed'; job: ClaimedIndexingJob } | { kind: 'not_claimable' } | { kind: 'not_found' };

export type ResultOutcome =
  | { kind: 'recorded' | 'already_recorded'; job: IndexingJob }
  | { kind: 'not_processing' }
  | { kind: 'not_found' };

export interface IndexingJobService {
  get(id: string): Promise<IndexingJob | null>;
  list(query: { status: IndexingJobStatus; limit: number }): Promise<IndexingJob[]>;
  claim(id: string): Promise<ClaimOutcome>;
  recordResult(id: string, result: IndexingJobResult): Promise<ResultOutcome>;
}

export interface IndexingJobServiceDeps {
  transactions: TransactionRunner;
  indexingJobs: IndexingJobDao;
  documents: DocumentDao;
  jobs: Pick<JobDao, 'notesForIndexingJob'>;
  corgis: Pick<CorgiService, 'upsertProfile'>;
  images: ImageStore;
  leaseSeconds: number;
  maxAttempts: number;
}

const NEVER_FINISHED = 'Processing never finished.';

export function createIndexingJobService(deps: IndexingJobServiceDeps): IndexingJobService {
  const { indexingJobs, documents } = deps;

  return {
    get: (id) => indexingJobs.get(id),

    async list({ status, limit }) {
      // "pending" means claimable work, which is what the poller asks for. Expired leases at the
      // cap are not claimable, so the poll is where they get moved to failed.
      if (status === 'pending') {
        await indexingJobs.failExhaustedLeases({
          maxAttempts: deps.maxAttempts,
          reason: NEVER_FINISHED
        });
        return indexingJobs.list({
          filter: { kind: 'claimable', maxAttempts: deps.maxAttempts },
          limit
        });
      }
      return indexingJobs.list({ filter: { kind: 'status', status }, limit });
    },

    async claim(id) {
      const claimed = await indexingJobs.claim(id, {
        leaseSeconds: deps.leaseSeconds,
        maxAttempts: deps.maxAttempts
      });
      if (!claimed) {
        await indexingJobs.failExhaustedLeases({
          maxAttempts: deps.maxAttempts,
          reason: NEVER_FINISHED,
          id
        });
        return { kind: (await indexingJobs.get(id)) ? 'not_claimable' : 'not_found' };
      }

      const doc = await documents.get(claimed.documentId);
      if (!doc) throw new Error('Claimed job has no document');
      const batchNotes = await deps.jobs.notesForIndexingJob(claimed.id);
      const notes = [batchNotes?.jobNotes, batchNotes?.hint].filter((note) => note).join('\n\n');
      return {
        kind: 'claimed',
        job: {
          jobId: claimed.id,
          documentId: doc.id,
          filename: doc.filename,
          mimeType: doc.mimeType,
          notes: notes === '' ? null : notes,
          contentBase64: doc.content.toString('base64'),
          attempts: claimed.attempts
        }
      };
    },

    // One transaction: any failure rolls the corgi, chunks, document link and job state all back.
    async recordResult(id, result) {
      const { outcome, replacedImage } = await deps.transactions.run(async (tx) => {
        const recorded = (outcome: ResultOutcome, replaced: string | null = null) => ({
          outcome,
          replacedImage: replaced
        });
        const job = await tx.indexingJobs.lockForResult(id);
        if (!job) return recorded({ kind: 'not_found' });
        if (job.status === 'succeeded') return recorded({ kind: 'already_recorded', job });
        if (job.status !== 'processing') return recorded({ kind: 'not_processing' });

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
          let replaced: string | null = null;
          if (result.photo) {
            const imagePath = await deps.images.save(corgi.id, job.documentId, result.photo);
            // The upsert holds this corgi's row lock until commit, so a concurrent result for the
            // same corgi cannot change the path between reading the old one and writing the new.
            const previous = await tx.corgis.replaceImagePath(corgi.id, imagePath);
            if (previous !== imagePath) replaced = previous;
          }
          const finished = await tx.indexingJobs.finish(id, {
            status: 'succeeded',
            outcome: 'accepted',
            reason: null,
            corgiId: corgi.id
          });
          return recorded({ kind: 'recorded', job: finished }, replaced);
        }

        const terminal: IndexingJobTerminalState =
          result.kind === 'rejected'
            ? { status: 'succeeded', outcome: 'rejected', reason: result.reason }
            : { status: 'failed', outcome: null, reason: result.reason };
        return recorded({ kind: 'recorded', job: await tx.indexingJobs.finish(id, terminal) });
      });
      if (replacedImage !== null) await deps.images.remove(replacedImage).catch(() => undefined);
      return outcome;
    }
  };
}
