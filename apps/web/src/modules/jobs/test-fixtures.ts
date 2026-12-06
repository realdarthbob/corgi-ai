import type { JobDetail, JobDocument } from '@corgi-ai/shared';

export function makeDocument(overrides: Partial<JobDocument> = {}): JobDocument {
  return {
    documentId: 'doc-1',
    indexingJobId: 'ij-1',
    filename: 'record.pdf',
    mimeType: 'application/pdf',
    byteSize: 1024,
    hint: null,
    title: null,
    documentKind: null,
    documentDate: null,
    submittedAt: '2026-11-01T09:59:00Z',
    status: 'pending',
    outcome: null,
    reason: null,
    corgiId: null,
    attempts: 0,
    ...overrides
  };
}

export function makeJob(overrides: Partial<JobDetail> = {}): JobDetail {
  return {
    id: 'job-1',
    name: null,
    notes: null,
    status: 'processing',
    documentCount: 1,
    succeededCount: 0,
    maxAttempts: 3,
    createdAt: '2026-11-01T10:00:00Z',
    updatedAt: '2026-11-01T10:05:00Z',
    documents: [makeDocument()],
    ...overrides
  };
}
