// Task 6.1 verification (design D3, D4). Applies every migration to a fresh PGlite and checks the
// jobs schema and the derived-status query. Run from the repo root:
//   node openspec/changes/multi-document-jobs/checks/schema-jobs.mjs [migrationsDir]
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const dir = process.argv[2] ?? 'apps/api/migrations';
const require = createRequire(pathToFileURL(`${process.cwd()}/apps/api/package.json`));
const { PGlite } = await import(pathToFileURL(require.resolve('@electric-sql/pglite')).href);
const { vector } = await import(pathToFileURL(require.resolve('@electric-sql/pglite/vector')).href);

const fail = (message) => {
  console.error(`FAIL: ${message}`);
  process.exit(1);
};
const files = readdirSync(dir)
  .filter((f) => /^V\d+_.*\.sql$/.test(f))
  .sort();
if (files.join() !== 'V001_initial_schema.sql') fail(`expected only V001, found ${files.join()}`);

const db = new PGlite({ extensions: { vector } });
for (const file of files) await db.exec(readFileSync(`${dir}/${file}`, 'utf8'));

const columns = async (table) =>
  Object.fromEntries(
    (
      await db.query(
        `SELECT column_name, is_nullable FROM information_schema.columns WHERE table_name = $1`,
        [table]
      )
    ).rows.map((r) => [r.column_name, r.is_nullable])
  );
const jobs = await columns('jobs');
for (const [name, nullable] of Object.entries({
  id: 'NO',
  name: 'YES',
  notes: 'YES',
  created_at: 'NO',
  updated_at: 'NO'
})) {
  if (jobs[name] !== nullable) fail(`jobs.${name} must exist with is_nullable=${nullable}`);
}
const ij = await columns('indexing_jobs');
if (ij.job_id !== 'NO' || ij.position !== 'NO')
  fail('indexing_jobs.job_id and position must be NOT NULL');
if ((await columns('documents')).notes !== 'YES') fail('documents.notes must be kept');

const rejects = (sql, params) =>
  db.query(sql, params).then(
    () => false,
    () => true
  );
const document = async () =>
  (
    await db.query(
      `INSERT INTO documents (filename, mime_type, byte_size, content)
       VALUES ('a.txt', 'text/plain', 1, '\\x00') RETURNING id`
    )
  ).rows[0].id;
const job = async (name = null) =>
  (await db.query(`INSERT INTO jobs (name) VALUES ($1) RETURNING id`, [name])).rows[0].id;
const indexingJob = (jobId, position, documentId, status = 'pending', attempts = 0) =>
  db.query(
    `INSERT INTO indexing_jobs (job_id, position, document_id, status, attempts) VALUES ($1, $2, $3, $4, $5)`,
    [jobId, position, documentId, status, attempts]
  );

const j1 = await job('mixed');
const d1 = await document();
await indexingJob(j1, 0, d1, 'succeeded', 1);
if (
  !(await rejects(`INSERT INTO indexing_jobs (job_id, position, document_id) VALUES ($1, 0, $2)`, [
    j1,
    d1
  ]))
)
  fail('(job_id, position) must be unique');
if (
  !(await rejects(
    `INSERT INTO indexing_jobs (job_id, position, document_id) VALUES (gen_random_uuid(), 0, $1)`,
    [d1]
  ))
)
  fail('job_id must reference jobs');
if (!(await rejects(`INSERT INTO indexing_jobs (position, document_id) VALUES (0, $1)`, [d1])))
  fail('job_id must be required');
await indexingJob(j1, 1, await document(), 'failed', 1);

const STATUS = `
WITH counted AS (
  SELECT j.id, count(*)::int AS document_count,
         count(*) FILTER (WHERE ij.status = 'succeeded')::int AS succeeded_count,
         count(*) FILTER (WHERE ij.status = 'failed' AND ij.attempts >= $1)::int AS exhausted_count
  FROM jobs j JOIN indexing_jobs ij ON ij.job_id = j.id GROUP BY j.id
)
SELECT CASE
  WHEN succeeded_count + exhausted_count < document_count THEN 'processing'
  WHEN exhausted_count = 0 THEN 'succeeded'
  WHEN succeeded_count = 0 THEN 'failed'
  ELSE 'partially_completed' END AS status
FROM counted WHERE id = $2`;
const status = async (id) => (await db.query(STATUS, [3, id])).rows[0].status;
if ((await status(j1)) !== 'processing') fail('failed with attempts left is processing');
await db.query(`UPDATE indexing_jobs SET attempts = 3 WHERE job_id = $1 AND position = 1`, [j1]);
if ((await status(j1)) !== 'partially_completed')
  fail('succeeded + exhausted is partially_completed');
const j2 = await job();
await indexingJob(j2, 0, await document(), 'failed', 3);
if ((await status(j2)) !== 'failed') fail('all exhausted is failed');
const j3 = await job();
await indexingJob(j3, 0, await document(), 'succeeded', 1);
if ((await status(j3)) !== 'succeeded') fail('all succeeded is succeeded');

await db.close();
console.log('ok: jobs schema and derived status');
