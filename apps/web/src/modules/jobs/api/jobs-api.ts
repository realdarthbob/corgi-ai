import type { JobDetail, JobListQuery, JobPageResponse } from '@corgi-ai/shared';

export interface JobsApi {
  list(query: JobListQuery, signal: AbortSignal): Promise<JobPageResponse>;
  get(id: string, signal: AbortSignal): Promise<JobDetail | null>;
}
