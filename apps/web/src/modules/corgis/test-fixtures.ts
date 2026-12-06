import type { CorgiDetail } from '@corgi-ai/shared';

export function makeCorgi(overrides: Partial<CorgiDetail> = {}): CorgiDetail {
  return {
    id: 'corgi-1',
    name: 'Biscuit',
    breed: 'pembroke',
    birthDate: '2022-03-14',
    description: 'Loves a good nap.',
    imageUrl: null,
    documents: [],
    createdAt: '2026-11-01T10:00:00Z',
    updatedAt: '2026-11-01T10:05:00Z',
    ...overrides
  };
}
