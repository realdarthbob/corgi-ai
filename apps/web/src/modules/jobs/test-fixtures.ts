import type { JobDetail } from '@corgi-ai/shared';

export function makeJob(overrides: Partial<JobDetail> = {}): JobDetail {
  return {
    id: 'job-1',
    documentId: 'doc-1',
    status: 'pending',
    outcome: null,
    reason: null,
    corgiId: null,
    attempts: 0,
    maxAttempts: 3,
    createdAt: '2026-11-01T10:00:00Z',
    updatedAt: '2026-11-01T10:05:00Z',
    document: {
      filename: 'record.pdf',
      mimeType: 'application/pdf',
      byteSize: 1024,
      title: null,
      documentKind: null,
      documentDate: null,
      notes: null,
      submittedAt: '2026-11-01T09:59:00Z'
    },
    ...overrides
  };
}
