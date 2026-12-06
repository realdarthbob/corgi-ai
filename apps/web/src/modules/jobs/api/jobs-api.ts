import type {
  JobDetail,
  JobListQuery,
  JobPageResponse,
  JobSubmissionResponse
} from '@corgi-ai/shared';
import type { NewJob } from '@/modules/jobs/types.ts';

export interface JobsApi {
  list(query: JobListQuery, signal: AbortSignal): Promise<JobPageResponse>;
  get(id: string, signal: AbortSignal): Promise<JobDetail | null>;
  create(job: NewJob, signal?: AbortSignal): Promise<JobSubmissionResponse>;
}
