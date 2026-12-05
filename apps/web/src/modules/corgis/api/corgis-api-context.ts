import { createContext, useContext } from 'react';
import type { CorgisApi } from '@/modules/corgis/api/corgis-api.ts';

export const CorgisApiContext = createContext<CorgisApi | null>(null);

export function useCorgisApi(): CorgisApi {
  const api = useContext(CorgisApiContext);
  if (!api) throw new Error('useCorgisApi needs a CorgisApiContext provider');
  return api;
}
