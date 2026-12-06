import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { CorgiDao, CorgiUpsert } from '@/dao/corgi.dao.ts';
import { fake } from '@/fake.ts';
import type { DocumentDao } from '@/dao/document.dao.ts';
import type { ImageStore } from '@/storage/image-store.ts';
import { DefaultCorgiService } from '@/services/corgi/corgi.service.ts';

test('a profile is upserted under its normalised name with the name kept as written', async () => {
  const seen: CorgiUpsert[] = [];
  const corgis = fake<CorgiDao>({
    upsert: (corgi) => {
      seen.push(corgi);
      return Promise.resolve({ id: 'c-1' });
    }
  });
  const service = new DefaultCorgiService(
    fake<CorgiDao>({}),
    fake<ImageStore>({}),
    fake<DocumentDao>({})
  );

  const result = await service.upsertProfile(corgis, {
    name: '  Biscuit ',
    breed: 'pembroke',
    birthDate: null,
    description: 'Loud'
  });

  assert.deepEqual(result, { id: 'c-1' });
  assert.deepEqual(seen, [
    {
      name: '  Biscuit ',
      normalizedName: 'biscuit',
      breed: 'pembroke',
      birthDate: null,
      description: 'Loud'
    }
  ]);
});

test('a list is the DAO page with the requested page and size', async () => {
  const seen: unknown[] = [];
  const service = new DefaultCorgiService(
    fake<CorgiDao>({
      list: (query) => {
        seen.push(query);
        return Promise.resolve({ items: [], total: 41 });
      }
    }),
    fake<ImageStore>({}),
    fake<DocumentDao>({})
  );

  const page = await service.list({ page: 3, pageSize: 10, q: 'bis' });

  assert.deepEqual(page, { items: [], total: 41, page: 3, pageSize: 10 });
  assert.deepEqual(seen, [{ page: 3, pageSize: 10, q: 'bis' }]);
});
