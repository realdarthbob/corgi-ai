import type { BaseCheckpointSaver } from '@langchain/langgraph';
import type { ThreadSaver } from '@langchain/langgraph-api/experimental/embed';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';

export interface Queryable {
  query(text: string, params?: unknown[]): Promise<{ rows: unknown[] }>;
}

type Thread = Awaited<ReturnType<ThreadSaver['get']>>;
type SearchOptions = Parameters<NonNullable<ThreadSaver['search']>>[0];

export type PostgresThreadSaver = Required<ThreadSaver> & {
  setup(): Promise<void>;
};

const threadRowSchema = z.object({
  thread_id: z.string(),
  metadata: z.record(z.string(), z.unknown()),
  created_at: z.coerce.date(),
  updated_at: z.coerce.date()
});
const searchRowSchema = threadRowSchema.extend({ total: z.coerce.number() });

const SORT_COLUMNS = { created_at: 'created_at', updated_at: 'updated_at' } as const;
const SORT_ORDERS = { asc: 'ASC', desc: 'DESC' } as const;

const COLUMNS = 'thread_id, metadata, created_at, updated_at';

// Timestamps go beyond the embed `Thread` type; SDK clients expect them on thread responses.
function toThread(row: z.infer<typeof threadRowSchema>): Thread {
  const thread = {
    thread_id: row.thread_id,
    metadata: row.metadata,
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString()
  };
  return thread;
}

export function createPostgresThreadSaver(
  db: Queryable,
  checkpointer: BaseCheckpointSaver
): PostgresThreadSaver {
  return {
    async setup() {
      await db.query(`
        CREATE TABLE IF NOT EXISTS agent_threads (
          thread_id uuid PRIMARY KEY,
          metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        )
      `);
    },

    async get(id) {
      const { rows } = await db.query(`SELECT ${COLUMNS} FROM agent_threads WHERE thread_id = $1`, [
        id
      ]);
      const [row] = rows;
      if (row === undefined) {
        throw new HTTPException(404, { message: `Thread ${id} not found` });
      }
      return toThread(threadRowSchema.parse(row));
    },

    async set(id, { kind, metadata }) {
      // put replaces the metadata; patch merges into it. Both create a missing thread.
      const merge =
        kind === 'patch' ? 'agent_threads.metadata || EXCLUDED.metadata' : 'EXCLUDED.metadata';
      const { rows } = await db.query(
        `INSERT INTO agent_threads (thread_id, metadata) VALUES ($1, $2::jsonb)
         ON CONFLICT (thread_id) DO UPDATE SET metadata = ${merge}, updated_at = now()
         RETURNING ${COLUMNS}`,
        [id, JSON.stringify(metadata ?? {})]
      );
      return toThread(threadRowSchema.parse(rows[0]));
    },

    async delete(id) {
      await db.query('DELETE FROM agent_threads WHERE thread_id = $1', [id]);
      await checkpointer.deleteThread(id);
    },

    async *search({ metadata, limit, offset, sortBy, sortOrder }: SearchOptions) {
      const { rows } = await db.query(
        `SELECT ${COLUMNS}, (count(*) OVER ())::int AS total FROM agent_threads
         WHERE metadata @> $1::jsonb
         ORDER BY ${SORT_COLUMNS[sortBy]} ${SORT_ORDERS[sortOrder]}, thread_id
         LIMIT $2 OFFSET $3`,
        [JSON.stringify(metadata ?? {}), limit, offset]
      );
      for (const raw of rows) {
        const { total, ...row } = searchRowSchema.parse(raw);
        yield { thread: toThread(row), total };
      }
    }
  };
}
