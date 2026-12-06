import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PgCorgiDao } from '@/dao/corgi.dao.ts';
import { createTestDatabase } from '@/testing.ts';

test('an upsert on an existing normalised name keeps known details and fills missing ones', async (t) => {
  const { client } = await createTestDatabase(t);
  const corgis = new PgCorgiDao(client);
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
  const [row, ...rest] = (await corgis.list({ page: 1, pageSize: 20 })).items;
  assert.equal(rest.length, 0);
  assert.deepEqual(
    [row?.breed, row?.birthDate, row?.description],
    ['cardigan', '2020-01-01', 'Loud']
  );
});

test('replaceImagePath returns the previous path and stores the new one', async (t) => {
  const { client } = await createTestDatabase(t);
  const corgis = new PgCorgiDao(client);
  const { id } = await corgis.upsert({
    name: 'Biscuit',
    normalizedName: 'biscuit',
    breed: null,
    birthDate: null,
    description: ''
  });

  const first = await corgis.replaceImagePath(id, `${id}/a.jpg`);
  const second = await corgis.replaceImagePath(id, `${id}/b.jpg`);

  assert.equal(first, null);
  assert.equal(second, `${id}/a.jpg`);
  const { rows } = await client.query<{ image_path: string }>(
    'SELECT image_path FROM corgis WHERE id = $1',
    [id]
  );
  assert.equal(rows[0]?.image_path, `${id}/b.jpg`);
});
