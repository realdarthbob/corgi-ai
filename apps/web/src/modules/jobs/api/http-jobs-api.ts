import {
  jobDetailSchema,
  jobPageResponseSchema,
  jobSubmissionMetadataSchema,
  jobSubmissionResponseSchema,
  type JobDetail,
  type JobListQuery,
  type JobPageResponse,
  type JobSubmissionResponse
} from '@corgi-ai/shared';
import { HttpClient } from '@/lib/http-client.ts';
import type { JobsApi } from '@/modules/jobs/api/jobs-api.ts';
import type { NewJob } from '@/modules/jobs/types.ts';

export class HttpJobsApi implements JobsApi {
  private readonly fetch: typeof globalThis.fetch;

  constructor(fetch: typeof globalThis.fetch) {
    this.fetch = fetch;
  }

  list(query: JobListQuery, signal: AbortSignal): Promise<JobPageResponse> {
    return HttpClient.request(
      this.fetch,
      HttpClient.url('/api/v1/jobs', {
        page: query.page,
        pageSize: query.pageSize,
        status: query.status
      }),
      jobPageResponseSchema,
      { signal }
    );
  }

  get(id: string, signal: AbortSignal): Promise<JobDetail | null> {
    return HttpClient.find(this.fetch, `/api/v1/jobs/${encodeURIComponent(id)}`, jobDetailSchema, {
      signal
    });
  }

  create(job: NewJob, signal?: AbortSignal): Promise<JobSubmissionResponse> {
    const metadata = jobSubmissionMetadataSchema.parse({
      name: job.name,
      notes: job.notes,
      hints: job.files.map(({ hint }) => hint)
    });
    const body = new FormData();
    body.append('metadata', JSON.stringify(metadata));
    for (const { file } of job.files) body.append('file', file);
    return HttpClient.request(
      this.fetch,
      '/api/v1/jobs',
      jobSubmissionResponseSchema,
      { method: 'POST', body, ...(signal && { signal }) },
      201
    );
  }
}
