import {
  corgiDetailSchema,
  corgiPageResponseSchema,
  type CorgiDetail,
  type CorgiListQuery,
  type CorgiPageResponse
} from '@corgi-ai/shared';
import { Paging } from '@/lib/paging.ts';
import type { CorgisApi } from '@/modules/corgis/api/corgis-api.ts';

export class MockCorgisApi implements CorgisApi {
  private readonly seed: CorgiDetail[];
  private readonly latencyMs: number;

  constructor(seed: CorgiDetail[], latencyMs: number) {
    this.seed = seed;
    this.latencyMs = latencyMs;
  }

  async list(query: CorgiListQuery, _signal: AbortSignal): Promise<CorgiPageResponse> {
    await this.wait();
    const needle = query.q?.toLowerCase();
    const matching = this.seed
      .filter(
        (corgi) =>
          needle === undefined ||
          corgi.name.toLowerCase().includes(needle) ||
          corgi.description.toLowerCase().includes(needle)
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
    return corgiPageResponseSchema.parse({
      items: Paging.slice(matching, query.page, query.pageSize),
      total: matching.length,
      page: query.page,
      pageSize: query.pageSize
    });
  }

  async get(id: string, _signal: AbortSignal): Promise<CorgiDetail | null> {
    await this.wait();
    const corgi = this.seed.find((candidate) => candidate.id === id);
    return corgi ? corgiDetailSchema.parse(corgi) : null;
  }

  private wait(): Promise<void> {
    return new Promise((resolve) => {
      setTimeout(resolve, this.latencyMs);
    });
  }
}
