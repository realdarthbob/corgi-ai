import { createContext, useContext } from 'react';
import type { JobsApi } from '@/modules/jobs/api/jobs-api.ts';

export const JobsApiContext = createContext<JobsApi | null>(null);

export function useJobsApi(): JobsApi {
  const api = useContext(JobsApiContext);
  if (!api) throw new Error('useJobsApi needs a JobsApiContext provider');
  return api;
}
