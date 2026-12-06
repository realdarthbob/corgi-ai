import { z } from 'zod';

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().min(1).default('0.0.0.0'),
  JOB_LEASE_SECONDS: z.coerce.number().int().positive().default(900),
  JOB_MAX_ATTEMPTS: z.coerce.number().int().positive().default(3),
  IMAGE_STORAGE_DIR: z.string().min(1).default('data/images'),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ })
});

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  return envSchema.parse(source);
}
