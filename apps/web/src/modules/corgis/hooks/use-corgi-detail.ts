import { useAsync } from '@/lib/use-async.ts';
import { useCorgisApi } from '@/modules/corgis/api/corgis-api-context.ts';

export function useCorgiDetail(id: string) {
  const api = useCorgisApi();
  return useAsync((signal) => api.get(id, signal), id);
}
