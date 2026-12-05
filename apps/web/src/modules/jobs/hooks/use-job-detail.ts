import { useAsync } from '@/lib/use-async.ts';
import { useJobsApi } from '@/modules/jobs/api/jobs-api-context.ts';

export function useJobDetail(id: string) {
  const api = useJobsApi();
  return useAsync((signal) => api.get(id, signal), id);
}
