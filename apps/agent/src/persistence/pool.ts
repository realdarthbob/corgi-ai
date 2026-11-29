import pg from 'pg';

export function createPool(connectionString: string) {
  const pool = new pg.Pool({ connectionString });
  pool.on('error', (err) => {
    process.stderr.write(`Agent database client error: ${err.message}\n`);
  });
  return pool;
}
