import type { JobListQuery } from '@corgi-ai/shared';
import { useAsync } from '@/lib/use-async.ts';
import { useJobsApi } from '@/modules/jobs/api/jobs-api-context.ts';

export function useJobList(query: JobListQuery) {
  const api = useJobsApi();
  return useAsync((signal) => api.list(query, signal), JSON.stringify(query));
}
