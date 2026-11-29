import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createDatabase } from '@/db/client.ts';
import { MIGRATIONS_FOLDER } from '@/db/migrations.ts';
import { env } from '@/env.ts';

// `npm run db:migrate`: applies pending migrations. Safe to run repeatedly.
const database = createDatabase(env.DATABASE_URL, (err) => {
  process.stderr.write(`Database client error: ${err.message}\n`);
});

try {
  await migrate(database.db, { migrationsFolder: MIGRATIONS_FOLDER });
  process.stdout.write('API database migrations applied\n');
} catch (err) {
  // Print the reason only, never the connection string
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`API database migration failed: ${message}\n`);
  process.exitCode = 1;
} finally {
  await database.close();
}
