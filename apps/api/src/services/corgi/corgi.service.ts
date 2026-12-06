import {
  CorgiImages,
  type CorgiDetail,
  type CorgiListQuery,
  type CorgiPageResponse,
  type CorgiProfile
} from '@corgi-ai/shared';
import type { CorgiDao } from '@/dao/corgi.dao.ts';
import type { DocumentDao } from '@/dao/document.dao.ts';
import type { ImageStore, StoredImage } from '@/storage/image-store.ts';
import { normalizeCorgiName } from '@/utils/names.ts';

export interface CorgiService {
  list(query: CorgiListQuery): Promise<CorgiPageResponse>;
  get(id: string): Promise<CorgiDetail | null>;
  image(id: string): Promise<StoredImage | null>;
  upsertProfile(corgis: CorgiDao, profile: CorgiProfile): Promise<{ id: string }>;
}

export class DefaultCorgiService implements CorgiService {
  constructor(
    private readonly corgis: CorgiDao,
    private readonly images: ImageStore,
    private readonly documents: Pick<DocumentDao, 'listForCorgi'>
  ) {}

  async list(query: CorgiListQuery) {
    const { items, total } = await this.corgis.list(query);
    return { items, total, page: query.page, pageSize: query.pageSize };
  }

  async get(id: string) {
    const stored = await this.corgis.get(id);
    if (!stored) return null;
    const { imagePath, ...profile } = stored;
    return {
      ...profile,
      imageUrl: imagePath === null ? null : CorgiImages.path(profile.id),
      documents: await this.documents.listForCorgi(id)
    };
  }

  async image(id: string) {
    const imagePath = (await this.corgis.get(id))?.imagePath ?? null;
    return imagePath === null ? null : this.images.read(imagePath);
  }

  upsertProfile(corgis: CorgiDao, profile: CorgiProfile) {
    return corgis.upsert({
      name: profile.name,
      normalizedName: normalizeCorgiName(profile.name),
      breed: profile.breed,
      birthDate: profile.birthDate,
      description: profile.description
    });
  }
}
