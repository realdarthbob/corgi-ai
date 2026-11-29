-- The API owns the `corgi_api` database and will store document embeddings there,
-- so pgvector must be available before any domain table can declare a vector column.
-- Written by hand rather than generated: drizzle-kit derives migrations from
-- ./src/db/schema.ts, which has no tables yet and cannot express an extension.
CREATE EXTENSION IF NOT EXISTS vector;
