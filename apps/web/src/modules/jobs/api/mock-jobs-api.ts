import {
  jobDetailSchema,
  jobPageResponseSchema,
  jobSubmissionMetadataSchema,
  jobSubmissionResponseSchema,
  MAX_FILES_PER_JOB,
  MimeTypes,
  type JobDetail,
  type JobListQuery,
  type JobPageResponse,
  type JobSubmissionResponse
} from '@corgi-ai/shared';
import { Paging } from '@/lib/paging.ts';
import type { JobsApi } from '@/modules/jobs/api/jobs-api.ts';
import { JobFileRules } from '@/modules/jobs/api/job-file-rules.ts';
import { JobStatusRules } from '@/modules/jobs/api/job-status-rules.ts';
import type { NewJob } from '@/modules/jobs/types.ts';

const MAX_ATTEMPTS = 3;

export class MockJobsApi implements JobsApi {
  private readonly jobs: JobDetail[];
  private readonly latencyMs: number;

  constructor(seed: JobDetail[], latencyMs: number) {
    this.jobs = [...seed];
    this.latencyMs = latencyMs;
  }

  async list(query: JobListQuery, _signal: AbortSignal): Promise<JobPageResponse> {
    await this.wait();
    const matching = this.jobs
      .map((job) => this.derived(job))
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
    const job = this.jobs.find((candidate) => candidate.id === id);
    return job ? jobDetailSchema.parse(this.derived(job)) : null;
  }

  async create(job: NewJob, _signal?: AbortSignal): Promise<JobSubmissionResponse> {
    await this.wait();
    if (job.files.length < 1 || job.files.length > MAX_FILES_PER_JOB) {
      throw new Error(`a job needs one to ${String(MAX_FILES_PER_JOB)} files`);
    }
    const metadata = jobSubmissionMetadataSchema.parse({
      name: job.name,
      notes: job.notes,
      hints: job.files.map(({ hint }) => hint)
    });
    const now = new Date().toISOString();
    const documents = job.files.map(({ file }, index) => {
      if (JobFileRules.problem(file) !== null) {
        throw new Error(`${file.name} cannot be submitted`);
      }
      return {
        documentId: crypto.randomUUID(),
        indexingJobId: crypto.randomUUID(),
        filename: file.name,
        mimeType: MimeTypes.resolve(file.name, file.type),
        byteSize: file.size,
        hint: metadata.hints[index] ?? null,
        title: null,
        documentKind: null,
        documentDate: null,
        submittedAt: now,
        status: 'pending' as const,
        outcome: null,
        reason: null,
        corgiId: null,
        attempts: 0
      };
    });
    const id = crypto.randomUUID();
    this.jobs.push({
      id,
      name: metadata.name,
      notes: metadata.notes,
      ...JobStatusRules.derive(documents, MAX_ATTEMPTS),
      maxAttempts: MAX_ATTEMPTS,
      createdAt: now,
      updatedAt: now,
      documents
    });
    return jobSubmissionResponseSchema.parse({
      jobId: id,
      documentIds: documents.map((document) => document.documentId)
    });
  }

  private derived(job: JobDetail): JobDetail {
    return { ...job, ...JobStatusRules.derive(job.documents, job.maxAttempts) };
  }

  private wait(): Promise<void> {
    return new Promise((resolve) => {
      setTimeout(resolve, this.latencyMs);
    });
  }
}
