import type { IndexingJob, IndexingJobOutcome, IndexingJobStatus } from '@corgi-ai/shared';
import type { Queryable } from '@/db/queryable.ts';
import { indexingJobRowSchema, type IndexingJobRow } from '@/db/schemas/indexing_jobs.ts';

export type IndexingJobFilter =
  { kind: 'claimable'; maxAttempts: number } | { kind: 'status'; status: IndexingJobStatus };

export interface IndexingJobTerminalState {
  status: 'succeeded' | 'failed';
  outcome: IndexingJobOutcome | null;
  reason: string | null;
  corgiId?: string;
}

export interface IndexingJobDao {
  insert(indexingJob: { documentId: string; jobId: string; position: number }): Promise<string>;
  get(id: string): Promise<IndexingJob | null>;
  list(query: { filter: IndexingJobFilter; limit: number }): Promise<IndexingJob[]>;
  claim(
    id: string,
    claim: { leaseSeconds: number; maxAttempts: number }
  ): Promise<IndexingJob | null>;
  failExhaustedLeases(exhausted: {
    maxAttempts: number;
    reason: string;
    id?: string;
  }): Promise<void>;
  lockForResult(id: string): Promise<IndexingJob | null>;
  finish(id: string, terminal: IndexingJobTerminalState): Promise<IndexingJob>;
}

function toJob(raw: unknown): IndexingJob {
  const row: IndexingJobRow = indexingJobRowSchema.parse(raw);
  return {
    id: row.id,
    documentId: row.document_id,
    status: row.status,
    outcome: row.outcome,
    reason: row.reason,
    corgiId: row.corgi_id,
    attempts: row.attempts,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString()
  };
}

const CLAIMABLE = `(
  status = 'pending'
  OR (status = 'failed' AND attempts < $1)
  OR (status = 'processing' AND lease_expires_at < now() AND attempts < $1)
)`;

// First attempts, then retries, then recovered leases, so retries never starve new work.
const CLAIM_ORDER = `CASE status WHEN 'pending' THEN 0 WHEN 'failed' THEN 1 ELSE 2 END`;

export function createIndexingJobDao(q: Queryable): IndexingJobDao {
  return {
    async insert({ documentId, jobId, position }) {
      const { rows } = await q.query(
        'INSERT INTO indexing_jobs (document_id, job_id, position) VALUES ($1, $2, $3) RETURNING id',
        [documentId, jobId, position]
      );
      const row = rows[0];
      if (!row) throw new Error('Job insert returned no row');
      return indexingJobRowSchema.pick({ id: true }).parse(row).id;
    },

    async get(id) {
      const { rows } = await q.query('SELECT * FROM indexing_jobs WHERE id = $1', [id]);
      const row = rows[0];
      return row ? toJob(row) : null;
    },

    async list({ filter, limit }) {
      const { rows } =
        filter.kind === 'claimable'
          ? await q.query(
              `SELECT * FROM indexing_jobs WHERE ${CLAIMABLE}
               ORDER BY ${CLAIM_ORDER}, created_at, id LIMIT $2`,
              [filter.maxAttempts, limit]
            )
          : await q.query(
              'SELECT * FROM indexing_jobs WHERE status = $1 ORDER BY created_at, id LIMIT $2',
              [filter.status, limit]
            );
      return rows.map(toJob);
    },

    async claim(id, { leaseSeconds, maxAttempts }) {
      const { rows } = await q.query(
        `UPDATE indexing_jobs
         SET status = 'processing',
             attempts = attempts + 1,
             claimed_at = now(),
             lease_expires_at = now() + make_interval(secs => $3),
             updated_at = now()
         WHERE id = $2 AND ${CLAIMABLE}
         RETURNING *`,
        [maxAttempts, id, leaseSeconds]
      );
      const row = rows[0];
      return row ? toJob(row) : null;
    },

    // The conditional UPDATE re-checks both conditions, so a job reclaimed or finished in the
    // meantime is left alone.
    async failExhaustedLeases({ maxAttempts, reason, id }) {
      await q.query(
        `UPDATE indexing_jobs
         SET status = 'failed', reason = $2, lease_expires_at = NULL, updated_at = now()
         WHERE status = 'processing'
           AND lease_expires_at < now()
           AND attempts >= $1
           AND ($3::uuid IS NULL OR id = $3)`,
        [maxAttempts, reason, id ?? null]
      );
    },

    // The row lock serialises concurrent writers of the same job's result.
    async lockForResult(id) {
      const { rows } = await q.query('SELECT * FROM indexing_jobs WHERE id = $1 FOR UPDATE', [id]);
      const row = rows[0];
      return row ? toJob(row) : null;
    },

    async finish(id, terminal) {
      const { rows } = await q.query(
        `UPDATE indexing_jobs
         SET status = $2,
             outcome = $3,
             reason = $4,
             corgi_id = coalesce($5::uuid, corgi_id),
             lease_expires_at = NULL,
             updated_at = now()
         WHERE id = $1
         RETURNING *`,
        [id, terminal.status, terminal.outcome, terminal.reason, terminal.corgiId ?? null]
      );
      const row = rows[0];
      if (!row) throw new Error('Job update returned no row');
      return toJob(row);
    }
  };
}
