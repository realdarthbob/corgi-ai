import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCorgiDao } from '@/dao/corgi.dao.ts';
import { createTestDatabase } from '@/testing.ts';

test('an upsert on an existing normalised name keeps known details and fills missing ones', async (t) => {
  const { client } = await createTestDatabase(t);
  const corgis = createCorgiDao(client);
  const base = { name: 'Biscuit', normalizedName: 'biscuit' };

  const first = await corgis.upsert({
    ...base,
    breed: null,
    birthDate: '2020-01-01',
    description: ''
  });
  const second = await corgis.upsert({
    ...base,
    breed: 'cardigan',
    birthDate: '2021-01-01',
    description: 'Loud'
  });

  assert.equal(second.id, first.id);
  const [row, ...rest] = await corgis.list();
  assert.equal(rest.length, 0);
  assert.deepEqual(
    [row?.breed, row?.birthDate, row?.description],
    ['cardigan', '2020-01-01', 'Loud']
  );
});
