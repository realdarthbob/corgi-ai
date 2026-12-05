import type { CorgiListItem, CorgiProfile } from '@corgi-ai/shared';
import type { CorgiDao } from '@/dao/corgi.dao.ts';
import { normalizeCorgiName } from '@/utils/names.ts';

export interface CorgiService {
  list(): Promise<CorgiListItem[]>;
  upsertProfile(corgis: CorgiDao, profile: CorgiProfile): Promise<{ id: string }>;
}

export function createCorgiService(deps: { corgis: CorgiDao }): CorgiService {
  return {
    list: () => deps.corgis.list(),

    upsertProfile: (corgis, profile) =>
      corgis.upsert({
        name: profile.name,
        normalizedName: normalizeCorgiName(profile.name),
        breed: profile.breed,
        birthDate: profile.birthDate,
        description: profile.description
      })
  };
}
