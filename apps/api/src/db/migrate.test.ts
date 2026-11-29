import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite/vector';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { MIGRATIONS_FOLDER } from '@/db/migrations.ts';

// Runs the committed migrations against in-process Postgres (PGlite): no server, no network.
test('migrations apply to an empty database, are idempotent and enable pgvector', async (t) => {
  const client = new PGlite({ extensions: { vector } });
  t.after(() => client.close());
  const db = drizzle({ client });

  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });

  const { rows } = await client.query<{ extname: string }>(
    "select extname from pg_extension where extname = 'vector'"
  );
  assert.deepEqual(rows, [{ extname: 'vector' }]);
});
