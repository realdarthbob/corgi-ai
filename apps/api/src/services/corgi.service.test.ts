import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { CorgiDao, CorgiUpsert } from '@/dao/corgi.dao.ts';
import { fake } from '@/fake.ts';
import { createCorgiService } from '@/services/corgi.service.ts';

test('a profile is upserted under its normalised name with the name kept as written', async () => {
  const seen: CorgiUpsert[] = [];
  const corgis = fake<CorgiDao>({
    upsert: (corgi) => {
      seen.push(corgi);
      return Promise.resolve({ id: 'c-1' });
    }
  });
  const service = createCorgiService({ corgis: fake<CorgiDao>({}) });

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
