import pg from 'pg';

export type Database = ReturnType<typeof createDatabase>;

export function createDatabase(url: string, onError: (err: Error) => void) {
  const pool = new pg.Pool({ connectionString: url, connectionTimeoutMillis: 2000 });
  pool.on('error', onError);

  return {
    pool,
    async ping() {
      await pool.query('select 1');
    },
    async close() {
      await pool.end();
    }
  };
}
