import type { Queryable } from '@/db/queryable.ts';
import { createCorgiDao, type CorgiDao } from '@/dao/corgi.dao.ts';
import { createDocumentDao, type DocumentDao } from '@/dao/document.dao.ts';
import { createIndexingJobDao, type IndexingJobDao } from '@/dao/indexing-job.dao.ts';
import { PgJobDao, type JobDao } from '@/dao/job.dao.ts';

export interface TransactionDaos {
  corgis: CorgiDao;
  documents: DocumentDao;
  indexingJobs: IndexingJobDao;
  jobs: JobDao;
}

export interface TransactionRunner {
  run<T>(fn: (daos: TransactionDaos) => Promise<T>): Promise<T>;
}

export interface TransactionClient extends Queryable {
  release(): void;
}

export interface ClientPool {
  connect(): Promise<TransactionClient>;
}

export function daosOver(q: Queryable): TransactionDaos {
  return {
    corgis: createCorgiDao(q),
    documents: createDocumentDao(q),
    indexingJobs: createIndexingJobDao(q),
    jobs: new PgJobDao(q)
  };
}

export function createPgTransactionRunner(pool: ClientPool): TransactionRunner {
  return {
    async run(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(daosOver(client));
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw err;
      } finally {
        client.release();
      }
    }
  };
}
