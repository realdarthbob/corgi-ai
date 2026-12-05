import type { CorgiBreed, CorgiListItem } from '@corgi-ai/shared';
import type { Queryable } from '@/db/queryable.ts';
import { corgiRowSchema } from '@/db/schemas/corgis.ts';

export interface CorgiUpsert {
  name: string;
  normalizedName: string;
  breed: CorgiBreed | null;
  birthDate: string | null;
  description: string;
}

export interface CorgiDao {
  list(): Promise<CorgiListItem[]>;
  upsert(corgi: CorgiUpsert): Promise<{ id: string }>;
}

const COLUMNS =
  'id, name, normalized_name, breed, birth_date::text AS birth_date, description, created_at, updated_at';

export function createCorgiDao(q: Queryable): CorgiDao {
  return {
    async list() {
      const { rows } = await q.query(`SELECT ${COLUMNS} FROM corgis ORDER BY name, id`);
      return rows.map((raw) => {
        const row = corgiRowSchema.parse(raw);
        return {
          id: row.id,
          name: row.name,
          breed: row.breed,
          birthDate: row.birth_date,
          description: row.description,
          createdAt: row.created_at.toISOString(),
          updatedAt: row.updated_at.toISOString()
        };
      });
    },

    // One statement: a read-then-write would race on the unique normalized_name.
    async upsert(corgi) {
      const { rows } = await q.query(
        `INSERT INTO corgis (name, normalized_name, breed, birth_date, description)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (normalized_name) DO UPDATE SET
           breed = coalesce(corgis.breed, excluded.breed),
           birth_date = coalesce(corgis.birth_date, excluded.birth_date),
           description = CASE WHEN corgis.description = '' THEN excluded.description ELSE corgis.description END,
           updated_at = now()
         RETURNING id`,
        [corgi.name, corgi.normalizedName, corgi.breed, corgi.birthDate, corgi.description]
      );
      const row = rows[0];
      if (!row) throw new Error('Corgi upsert returned no row');
      return corgiRowSchema.pick({ id: true }).parse(row);
    }
  };
}
