import type { CorgiDetail, CorgiListQuery, CorgiPageResponse } from '@corgi-ai/shared';

export interface CorgisApi {
  list(query: CorgiListQuery, signal: AbortSignal): Promise<CorgiPageResponse>;
  get(id: string, signal: AbortSignal): Promise<CorgiDetail | null>;
}
