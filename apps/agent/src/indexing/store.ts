import {
  claimedIndexingJobSchema,
  indexingJobSchema,
  indexingJobListResponseSchema,
  jobDetailSchema,
  type ClaimedIndexingJob,
  type IndexingJob,
  type IndexingJobResult,
  type JobDetail
} from '@corgi-ai/shared';
import { STORE_TIMEOUT_MS } from '@/constants.ts';

export type StoreFailure = 'conflict' | 'not_found' | 'unavailable';

export type StoreResult<T> = { ok: true; value: T } | { ok: false; failure: StoreFailure };

export interface CorgiStore {
  getJob(jobId: string): Promise<StoreResult<JobDetail>>;
  listPendingIndexingJobs(): Promise<StoreResult<IndexingJob[]>>;
  getIndexingJob(indexingJobId: string): Promise<StoreResult<IndexingJob>>;
  claimIndexingJob(indexingJobId: string): Promise<StoreResult<ClaimedIndexingJob>>;
  recordIndexingJobResult(
    indexingJobId: string,
    result: IndexingJobResult
  ): Promise<StoreResult<IndexingJob>>;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const ok = <T>(value: T): StoreResult<T> => ({ ok: true, value });
const fail = (failure: StoreFailure): StoreResult<never> => ({ ok: false, failure });

export function createHttpCorgiStore(
  baseUrl: string,
  fetchImpl: FetchLike = fetch,
  timeoutMs = STORE_TIMEOUT_MS
): CorgiStore {
  const root = baseUrl.replace(/\/+$/, '');

  async function call<T>(
    path: string,
    init: RequestInit,
    parse: (body: unknown) => T
  ): Promise<StoreResult<T>> {
    let response: Response;
    try {
      response = await fetchImpl(`${root}/api/v1${path}`, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs)
      });
    } catch {
      return fail('unavailable');
    }
    if (response.status === 409) return fail('conflict');
    if (response.status === 404) return fail('not_found');
    if (!response.ok) return fail('unavailable');
    try {
      return ok(parse(await response.json()));
    } catch {
      return fail('unavailable');
    }
  }

  const post = (body?: unknown): RequestInit => ({
    method: 'POST',
    ...(body !== undefined && {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    })
  });

  return {
    getJob: (jobId) =>
      call(`/jobs/${encodeURIComponent(jobId)}`, { method: 'GET' }, (body) =>
        jobDetailSchema.parse(body)
      ),
    listPendingIndexingJobs: () =>
      call('/indexing-jobs?status=pending', { method: 'GET' }, (body) =>
        indexingJobListResponseSchema.parse(body)
      ),
    getIndexingJob: (indexingJobId) =>
      call(`/indexing-jobs/${encodeURIComponent(indexingJobId)}`, { method: 'GET' }, (body) =>
        indexingJobSchema.parse(body)
      ),
    claimIndexingJob: (indexingJobId) =>
      call(`/indexing-jobs/${encodeURIComponent(indexingJobId)}/claim`, post(), (body) =>
        claimedIndexingJobSchema.parse(body)
      ),
    recordIndexingJobResult: (indexingJobId, result) =>
      call(`/indexing-jobs/${encodeURIComponent(indexingJobId)}/result`, post(result), (body) =>
        indexingJobSchema.parse(body)
      )
  };
}
