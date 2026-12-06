import type { Job, JobDetail, JobListQuery } from '@corgi-ai/shared';
import type { Queryable } from '@/db/queryable.ts';
import {
  jobCountRowSchema,
  jobDocumentRowSchema,
  jobNotesRowSchema,
  jobRowSchema,
  jobSummaryRowSchema
} from '@/db/schemas/jobs.ts';

export interface JobDao {
  insert(job: { name: string | null; notes: string | null }): Promise<string>;
  list(query: JobListQuery & { maxAttempts: number }): Promise<{ items: Job[]; total: number }>;
  get(id: string, maxAttempts: number): Promise<JobDetail | null>;
  notesForIndexingJob(
    indexingJobId: string
  ): Promise<{ jobNotes: string | null; hint: string | null } | null>;
}

const DERIVED = `
WITH counted AS (
  SELECT j.id, j.name, j.notes, j.created_at,
         greatest(j.updated_at, max(ij.updated_at)) AS updated_at,
         count(*)::int AS document_count,
         count(*) FILTER (WHERE ij.status = 'succeeded')::int AS succeeded_count,
         count(*) FILTER (WHERE ij.status = 'failed' AND ij.attempts >= $1)::int AS exhausted_count
  FROM jobs j JOIN indexing_jobs ij ON ij.job_id = j.id
  GROUP BY j.id
), derived AS (
  SELECT *, CASE
    WHEN succeeded_count + exhausted_count < document_count THEN 'processing'
    WHEN exhausted_count = 0 THEN 'succeeded'
    WHEN succeeded_count = 0 THEN 'failed'
    ELSE 'partially_completed' END AS status
  FROM counted
)`;

const SUMMARY_COLUMNS =
  'id, name, notes, status, document_count, succeeded_count, created_at, updated_at';

const DOCUMENT_COLUMNS = `
  d.id AS document_id, ij.id AS indexing_job_id, d.filename, d.mime_type, d.byte_size,
  d.notes AS hint, d.title, d.document_kind, d.document_date::text AS document_date,
  d.submitted_at, ij.status, ij.outcome, ij.reason, ij.corgi_id, ij.attempts`;

function toJob(raw: unknown): Job {
  const row = jobSummaryRowSchema.parse(raw);
  return {
    id: row.id,
    name: row.name,
    notes: row.notes,
    status: row.status,
    documentCount: row.document_count,
    succeededCount: row.succeeded_count,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString()
  };
}

export class PgJobDao implements JobDao {
  constructor(private readonly db: Queryable) {}

  async insert({ name, notes }: { name: string | null; notes: string | null }) {
    const { rows } = await this.db.query(
      'INSERT INTO jobs (name, notes) VALUES ($1, $2) RETURNING id',
      [name, notes]
    );
    const row = rows[0];
    if (!row) throw new Error('Job insert returned no row');
    return jobRowSchema.pick({ id: true }).parse(row).id;
  }

  async list({ status, page, pageSize, maxAttempts }: JobListQuery & { maxAttempts: number }) {
    const filter = status ?? null;
    const { rows } = await this.db.query(
      `${DERIVED}
       SELECT ${SUMMARY_COLUMNS} FROM derived
       WHERE ($2::text IS NULL OR status = $2)
       ORDER BY created_at DESC, id DESC
       LIMIT $3 OFFSET $4`,
      [maxAttempts, filter, pageSize, (page - 1) * pageSize]
    );
    const { rows: counts } = await this.db.query(
      `${DERIVED}
       SELECT count(*)::int AS total FROM derived WHERE ($2::text IS NULL OR status = $2)`,
      [maxAttempts, filter]
    );
    return { items: rows.map(toJob), total: jobCountRowSchema.parse(counts[0]).total };
  }

  async get(id: string, maxAttempts: number) {
    const { rows } = await this.db.query(
      `${DERIVED} SELECT ${SUMMARY_COLUMNS} FROM derived WHERE id = $2`,
      [maxAttempts, id]
    );
    const header = rows[0];
    if (!header) return null;
    const { rows: documentRows } = await this.db.query(
      `SELECT ${DOCUMENT_COLUMNS}
       FROM indexing_jobs ij JOIN documents d ON d.id = ij.document_id
       WHERE ij.job_id = $1
       ORDER BY ij.position`,
      [id]
    );
    return {
      ...toJob(header),
      maxAttempts,
      documents: documentRows.map((raw) => {
        const row = jobDocumentRowSchema.parse(raw);
        return {
          documentId: row.document_id,
          indexingJobId: row.indexing_job_id,
          filename: row.filename,
          mimeType: row.mime_type,
          byteSize: row.byte_size,
          hint: row.hint,
          title: row.title,
          documentKind: row.document_kind,
          documentDate: row.document_date,
          submittedAt: row.submitted_at.toISOString(),
          status: row.status,
          outcome: row.outcome,
          reason: row.reason,
          corgiId: row.corgi_id,
          attempts: row.attempts
        };
      })
    };
  }

  async notesForIndexingJob(indexingJobId: string) {
    const { rows } = await this.db.query(
      `SELECT j.notes AS job_notes, d.notes AS hint
       FROM indexing_jobs ij
       JOIN jobs j ON j.id = ij.job_id
       JOIN documents d ON d.id = ij.document_id
       WHERE ij.id = $1`,
      [indexingJobId]
    );
    const raw = rows[0];
    if (!raw) return null;
    const row = jobNotesRowSchema.parse(raw);
    return { jobNotes: row.job_notes, hint: row.hint };
  }
}
