import type { JobStatus } from '@corgi-ai/shared';

export type JobStatusFilter = JobStatus | 'all';

export type RetryHint = 'will-retry' | 'retries-exhausted';
