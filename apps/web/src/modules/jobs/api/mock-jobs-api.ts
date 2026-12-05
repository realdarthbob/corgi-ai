import {
  jobDetailSchema,
  jobPageResponseSchema,
  type JobDetail,
  type JobListQuery,
  type JobPageResponse
} from '@corgi-ai/shared';
import { Paging } from '@/lib/paging.ts';
import type { JobsApi } from '@/modules/jobs/api/jobs-api.ts';

export class MockJobsApi implements JobsApi {
  private readonly seed: JobDetail[];
  private readonly latencyMs: number;

  constructor(seed: JobDetail[], latencyMs: number) {
    this.seed = seed;
    this.latencyMs = latencyMs;
  }

  async list(query: JobListQuery, _signal: AbortSignal): Promise<JobPageResponse> {
    await this.wait();
    const matching = this.seed
      .filter((job) => query.status === undefined || job.status === query.status)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
    return jobPageResponseSchema.parse({
      items: Paging.slice(matching, query.page, query.pageSize),
      total: matching.length,
      page: query.page,
      pageSize: query.pageSize
    });
  }

  async get(id: string, _signal: AbortSignal): Promise<JobDetail | null> {
    await this.wait();
    const job = this.seed.find((candidate) => candidate.id === id);
    return job ? jobDetailSchema.parse(job) : null;
  }

  private wait(): Promise<void> {
    return new Promise((resolve) => {
      setTimeout(resolve, this.latencyMs);
    });
  }
}
