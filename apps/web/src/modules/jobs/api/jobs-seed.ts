import type { IndexingJobStatus, JobDetail, JobDocument } from '@corgi-ai/shared';
import { JobStatusRules } from '@/modules/jobs/api/job-status-rules.ts';

const MAX_ATTEMPTS = 3;

type DocumentSpec = [
  filename: string,
  status: IndexingJobStatus,
  attempts: number,
  corgiId: string | null,
  hint?: string
];

function document(jobId: string, position: number, spec: DocumentSpec, at: string): JobDocument {
  const [filename, status, attempts, corgiId, hint] = spec;
  const rejected = status === 'succeeded' && corgiId === null;
  return {
    documentId: `${jobId}-doc-${String(position)}`,
    indexingJobId: `${jobId}-ij-${String(position)}`,
    filename,
    mimeType: 'application/pdf',
    byteSize: 2048 * (position + 1),
    hint: hint ?? null,
    title: position % 2 === 1 ? `Record ${filename}` : null,
    documentKind: position % 3 === 2 ? null : 'vet_record',
    documentDate: position % 2 === 1 ? '2026-10-15' : null,
    submittedAt: at,
    status,
    outcome: status === 'succeeded' ? (rejected ? 'rejected' : 'accepted') : null,
    reason: rejected
      ? 'Document is not about a corgi'
      : status === 'failed'
        ? 'Embedding provider timed out'
        : null,
    corgiId,
    attempts
  };
}

function job(
  n: string,
  name: string | null,
  notes: string | null,
  createdAt: string,
  specs: DocumentSpec[]
): JobDetail {
  const id = `job-${n}`;
  const documents = specs.map((spec, position) => document(id, position, spec, createdAt));
  return {
    id,
    name,
    notes,
    ...JobStatusRules.derive(documents, MAX_ATTEMPTS),
    maxAttempts: MAX_ATTEMPTS,
    createdAt,
    updatedAt: createdAt.replace(':00Z', ':30Z'),
    documents
  };
}

const outcomes: DocumentSpec[] = [
  ['vet-report.pdf', 'succeeded', 1, 'corgi-waffles'],
  ['pedigree.pdf', 'failed', 3, null],
  ['feeding-plan.pdf', 'pending', 0, null],
  ['shot-record.pdf', 'processing', 1, null],
  ['photo-notes.pdf', 'succeeded', 1, null],
  ['checkup.pdf', 'failed', 1, null]
];

const singles = [...outcomes, ...outcomes, ...outcomes, ...outcomes].slice(0, 22).map((spec, i) => {
  const n = String(i + 4).padStart(2, '0');
  const day = String((i % 28) + 1).padStart(2, '0');
  return job(n, i % 5 === 0 ? null : `Batch ${n}`, null, `2026-11-${day}T10:${n}:00Z`, [spec]);
});

export const jobsSeed: JobDetail[] = [
  job('01', 'Biscuit records', 'Records for the spring visit', '2026-11-20T09:00:00Z', [
    ['vet-report.pdf', 'succeeded', 1, 'corgi-waffles', 'Annual check-up'],
    ['pedigree.pdf', 'failed', 3, null],
    ['vaccines.pdf', 'succeeded', 1, 'corgi-waffles']
  ]),
  job('02', null, null, '2026-11-21T09:00:00Z', [['scan.pdf', 'pending', 0, null]]),
  job('03', 'Retrying upload', null, '2026-11-22T09:00:00Z', [
    ['feeding-plan.pdf', 'succeeded', 1, 'corgi-nugget'],
    ['weights.pdf', 'failed', 1, null]
  ]),
  ...singles
];
