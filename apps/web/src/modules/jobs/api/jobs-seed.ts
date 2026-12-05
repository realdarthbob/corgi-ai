import type { JobDetail, JobStatus } from '@corgi-ai/shared';

function job(
  n: string,
  status: JobStatus,
  attempts: number,
  createdAt: string,
  updatedAt: string,
  corgiId: string | null
): JobDetail {
  const rejected = status === 'succeeded' && corgiId === null;
  return {
    id: `job-${n}`,
    documentId: `doc-${n}`,
    status,
    outcome: status === 'succeeded' ? (rejected ? 'rejected' : 'accepted') : null,
    reason: rejected
      ? 'Document is not about a corgi'
      : status === 'failed'
        ? 'Embedding provider timed out'
        : null,
    corgiId,
    attempts,
    maxAttempts: 3,
    createdAt,
    updatedAt,
    document: {
      filename: `record-${n}.pdf`,
      mimeType: 'application/pdf',
      byteSize: 2048 * Number(n),
      title: Number(n) % 2 === 0 ? `Record ${n}` : null,
      documentKind: Number(n) % 3 === 0 ? null : 'vet_record',
      documentDate: Number(n) % 2 === 0 ? '2026-10-15' : null,
      notes: Number(n) % 4 === 0 ? 'Annual check-up' : null,
      submittedAt: createdAt
    }
  };
}

export const jobsSeed: JobDetail[] = [
  job('01', 'succeeded', 1, '2026-11-01T11:07:00Z', '2026-11-01T12:07:30Z', 'corgi-waffles'),
  job('02', 'succeeded', 1, '2026-11-01T14:14:00Z', '2026-11-01T15:14:30Z', 'corgi-nugget'),
  job('03', 'failed', 3, '2026-11-02T17:21:00Z', '2026-11-02T18:21:30Z', null),
  job('04', 'pending', 0, '2026-11-02T10:28:00Z', '2026-11-02T11:28:30Z', null),
  job('05', 'succeeded', 1, '2026-11-03T13:35:00Z', '2026-11-03T14:35:30Z', null),
  job('06', 'processing', 1, '2026-11-03T16:42:00Z', '2026-11-03T17:42:30Z', null),
  job('07', 'failed', 3, '2026-11-04T09:49:00Z', '2026-11-04T10:49:30Z', null),
  job('08', 'succeeded', 1, '2026-11-04T09:49:00Z', '2026-11-04T10:49:30Z', 'corgi-nugget'),
  job('09', 'failed', 3, '2026-11-05T15:03:00Z', '2026-11-05T16:03:30Z', null),
  job('10', 'succeeded', 1, '2026-11-05T08:10:00Z', '2026-11-05T09:10:30Z', null),
  job('11', 'succeeded', 1, '2026-11-06T11:17:00Z', '2026-11-06T12:17:30Z', 'corgi-mochi'),
  job('12', 'failed', 2, '2026-11-06T14:24:00Z', '2026-11-06T15:24:30Z', null),
  job('13', 'pending', 0, '2026-11-07T17:31:00Z', '2026-11-07T18:31:30Z', null),
  job('14', 'succeeded', 1, '2026-11-07T10:38:00Z', '2026-11-07T11:38:30Z', 'corgi-nugget'),
  job('15', 'processing', 1, '2026-11-08T13:45:00Z', '2026-11-08T14:45:30Z', null),
  job('16', 'failed', 2, '2026-11-08T16:52:00Z', '2026-11-08T17:52:30Z', null),
  job('17', 'succeeded', 1, '2026-11-09T09:59:00Z', '2026-11-09T10:59:30Z', 'corgi-mochi'),
  job('18', 'failed', 2, '2026-11-09T12:06:00Z', '2026-11-09T13:06:30Z', null),
  job('19', 'succeeded', 1, '2026-11-10T15:13:00Z', '2026-11-10T16:13:30Z', 'corgi-waffles'),
  job('20', 'succeeded', 1, '2026-11-10T08:20:00Z', '2026-11-10T09:20:30Z', null),
  job('21', 'failed', 3, '2026-11-11T11:27:00Z', '2026-11-11T12:27:30Z', null),
  job('22', 'pending', 0, '2026-11-11T14:34:00Z', '2026-11-11T15:34:30Z', null),
  job('23', 'succeeded', 1, '2026-11-12T17:41:00Z', '2026-11-12T18:41:30Z', 'corgi-mochi'),
  job('24', 'processing', 1, '2026-11-12T10:48:00Z', '2026-11-12T11:48:30Z', null),
  job('25', 'failed', 3, '2026-11-13T13:55:00Z', '2026-11-13T14:55:30Z', null),
  job('26', 'succeeded', 1, '2026-11-13T16:02:00Z', '2026-11-13T17:02:30Z', 'corgi-nugget'),
  job('27', 'failed', 3, '2026-11-14T09:09:00Z', '2026-11-14T10:09:30Z', null),
  job('28', 'succeeded', 1, '2026-11-14T12:16:00Z', '2026-11-14T13:16:30Z', 'corgi-maple'),
  job('29', 'succeeded', 1, '2026-11-15T15:23:00Z', '2026-11-15T16:23:30Z', 'corgi-mochi'),
  job('30', 'failed', 2, '2026-11-15T08:30:00Z', '2026-11-15T09:30:30Z', null),
  job('31', 'pending', 0, '2026-11-16T11:37:00Z', '2026-11-16T12:37:30Z', null),
  job('32', 'succeeded', 1, '2026-11-16T14:44:00Z', '2026-11-16T15:44:30Z', 'corgi-nugget'),
  job('33', 'processing', 1, '2026-11-17T17:51:00Z', '2026-11-17T18:51:30Z', null),
  job('34', 'failed', 2, '2026-11-17T10:58:00Z', '2026-11-17T11:58:30Z', null),
  job('35', 'succeeded', 1, '2026-11-18T13:05:00Z', '2026-11-18T14:05:30Z', null),
  job('36', 'failed', 2, '2026-11-18T16:12:00Z', '2026-11-18T17:12:30Z', null),
  job('37', 'succeeded', 1, '2026-11-19T09:19:00Z', '2026-11-19T10:19:30Z', 'corgi-waffles'),
  job('38', 'succeeded', 1, '2026-11-19T12:26:00Z', '2026-11-19T13:26:30Z', 'corgi-nugget'),
  job('39', 'failed', 3, '2026-11-20T15:33:00Z', '2026-11-20T16:33:30Z', null),
  job('40', 'pending', 0, '2026-11-20T08:40:00Z', '2026-11-20T09:40:30Z', null),
  job('41', 'succeeded', 1, '2026-11-21T11:47:00Z', '2026-11-21T12:47:30Z', 'corgi-mochi'),
  job('42', 'processing', 1, '2026-11-21T14:54:00Z', '2026-11-21T15:54:30Z', null),
  job('43', 'failed', 3, '2026-11-22T17:01:00Z', '2026-11-22T18:01:30Z', null),
  job('44', 'succeeded', 1, '2026-11-22T10:08:00Z', '2026-11-22T11:08:30Z', 'corgi-nugget'),
  job('45', 'failed', 3, '2026-11-23T13:15:00Z', '2026-11-23T14:15:30Z', null)
];
