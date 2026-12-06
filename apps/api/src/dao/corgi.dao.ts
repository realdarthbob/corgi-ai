import type { CorgiBreed, CorgiListItem, CorgiListQuery } from '@corgi-ai/shared';
import type { Queryable } from '@/db/queryable.ts';
import { corgiCountRowSchema, corgiRowSchema, type CorgiRow } from '@/db/schemas/corgis.ts';

export interface CorgiUpsert {
  name: string;
  normalizedName: string;
  breed: CorgiBreed | null;
  birthDate: string | null;
  description: string;
}

const SEARCH = `($1::text IS NULL OR strpos(lower(name), lower($1)) > 0
                        OR strpos(lower(description), lower($1)) > 0)`;

export type StoredCorgi = CorgiListItem & { imagePath: string | null };

export interface CorgiDao {
  list(query: CorgiListQuery): Promise<{ items: CorgiListItem[]; total: number }>;
  upsert(corgi: CorgiUpsert): Promise<{ id: string }>;
  get(id: string): Promise<StoredCorgi | null>;
  replaceImagePath(corgiId: string, imagePath: string): Promise<string | null>;
}

const COLUMNS =
  'id, name, normalized_name, breed, birth_date::text AS birth_date, description, image_path, created_at, updated_at';

function toListItem(row: CorgiRow): CorgiListItem {
  return {
    id: row.id,
    name: row.name,
    breed: row.breed,
    birthDate: row.birth_date,
    description: row.description,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString()
  };
}

export class PgCorgiDao implements CorgiDao {
  constructor(private readonly db: Queryable) {}

  async list({ page, pageSize, q }: CorgiListQuery) {
    const search = q ?? null;
    const { rows } = await this.db.query(
      `SELECT ${COLUMNS} FROM corgis WHERE ${SEARCH}
       ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
      [search, pageSize, (page - 1) * pageSize]
    );
    const { rows: counts } = await this.db.query(
      `SELECT count(*)::int AS total FROM corgis WHERE ${SEARCH}`,
      [search]
    );
    return {
      items: rows.map((raw) => toListItem(corgiRowSchema.parse(raw))),
      total: corgiCountRowSchema.parse(counts[0]).total
    };
  }

  // One statement: a read-then-write would race on the unique normalized_name.
  async upsert(corgi: CorgiUpsert) {
    const { rows } = await this.db.query(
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

  async get(id: string) {
    const { rows } = await this.db.query(`SELECT ${COLUMNS} FROM corgis WHERE id = $1`, [id]);
    const raw = rows[0];
    if (!raw) return null;
    const row = corgiRowSchema.parse(raw);
    return { ...toListItem(row), imagePath: row.image_path };
  }

  async replaceImagePath(corgiId: string, imagePath: string) {
    const { rows } = await this.db.query('SELECT image_path FROM corgis WHERE id = $1', [corgiId]);
    const previous = corgiRowSchema.pick({ image_path: true }).parse(rows[0]).image_path;
    await this.db.query('UPDATE corgis SET image_path = $2 WHERE id = $1', [corgiId, imagePath]);
    return previous;
  }
}
