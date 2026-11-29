import { defineConfig } from 'drizzle-kit';

// Used by `npm run db:generate`. Migrations are applied by src/db/migrate.ts (`npm run db:migrate`),
// not by drizzle-kit, so no credentials are needed here.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  out: './drizzle'
});
