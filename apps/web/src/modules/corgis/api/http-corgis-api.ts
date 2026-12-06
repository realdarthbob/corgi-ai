import {
  corgiDetailSchema,
  corgiPageResponseSchema,
  type CorgiDetail,
  type CorgiListQuery,
  type CorgiPageResponse
} from '@corgi-ai/shared';
import { HttpClient } from '@/lib/http-client.ts';
import type { CorgisApi } from '@/modules/corgis/api/corgis-api.ts';

export class HttpCorgisApi implements CorgisApi {
  private readonly fetch: typeof globalThis.fetch;

  constructor(fetch: typeof globalThis.fetch) {
    this.fetch = fetch;
  }

  list(query: CorgiListQuery, signal: AbortSignal): Promise<CorgiPageResponse> {
    return HttpClient.request(
      this.fetch,
      HttpClient.url('/api/v1/corgis', { page: query.page, pageSize: query.pageSize, q: query.q }),
      corgiPageResponseSchema,
      { signal }
    );
  }

  get(id: string, signal: AbortSignal): Promise<CorgiDetail | null> {
    return HttpClient.find(
      this.fetch,
      `/api/v1/corgis/${encodeURIComponent(id)}`,
      corgiDetailSchema,
      {
        signal
      }
    );
  }
}
