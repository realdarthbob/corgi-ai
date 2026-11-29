import { z } from 'zod';
import { parseEnv, type Env } from '@/env.schema.ts';

// Validated at import: anything that imports this fails fast on bad config.
// Tests import `@/env.schema.ts` instead, so they never need ANTHROPIC_API_KEY.
function loadEnv(): Env {
  try {
    return parseEnv(process.env);
  } catch (err) {
    if (err instanceof z.ZodError) {
      process.stderr.write(`Invalid agent environment:\n${z.prettifyError(err)}\n`);
      process.exit(1);
    }
    throw err;
  }
}

export const env = loadEnv();
