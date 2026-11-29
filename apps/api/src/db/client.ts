import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from '@/db/schema.ts';

export type Database = ReturnType<typeof createDatabase>;

// The pool connects lazily, so the API starts (and serves) while the database is down
// and picks it up once it is reachable. `onError` receives idle-client errors, which
// would otherwise crash the process.
export function createDatabase(url: string, onError: (err: Error) => void) {
  const pool = new pg.Pool({ connectionString: url, connectionTimeoutMillis: 2000 });
  pool.on('error', onError);

  const db = drizzle({ client: pool, schema });

  return {
    db,
    async ping() {
      await db.execute(sql`select 1`);
    },
    async close() {
      await pool.end();
    }
  };
}
