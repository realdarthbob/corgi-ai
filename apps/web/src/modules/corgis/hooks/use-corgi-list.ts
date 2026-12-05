import type { CorgiListQuery } from '@corgi-ai/shared';
import { useAsync } from '@/lib/use-async.ts';
import { useCorgisApi } from '@/modules/corgis/api/corgis-api-context.ts';

export function useCorgiList(query: CorgiListQuery) {
  const api = useCorgisApi();
  return useAsync((signal) => api.list(query, signal), JSON.stringify(query));
}
