import { z } from 'zod';

const envSchema = z
  .object({
    PORT: z.coerce.number().int().min(1).max(65535).default(2024),
    HOST: z.string().min(1).default('0.0.0.0'),
    CORS_ORIGINS: z
      .string()
      .default('http://localhost:5173')
      .transform((value) =>
        value
          .split(',')
          .map((origin) => origin.trim())
          .filter((origin) => origin.length > 0)
      )
      .pipe(z.array(z.url()).min(1)),
    DATABASE_URL: z
      .string()
      .min(1)
      .refine((value) => /^postgres(ql)?:\/\//.test(value), {
        message: 'DATABASE_URL must be a PostgreSQL connection string'
      }),
    ANTHROPIC_API_KEY: z.string().min(1),
    ANTHROPIC_MODEL: z.string().min(1).default('claude-opus-5-5'),
    VOYAGE_API_KEY: z.string().min(1),
    API_URL: z.url().default('http://localhost:3000'),
    INDEXING_POLL_ENABLED: z.stringbool().default(true),
    INDEXING_POLL_INTERVAL_MS: z.coerce.number().int().positive().default(5000),
    INDEXING_POLL_GRACE_MS: z.coerce.number().int().nonnegative().default(60000),
    LANGSMITH_TRACING: z.stringbool().default(false),
    LANGSMITH_API_KEY: z.string().min(1).optional(),
    LANGSMITH_ENDPOINT: z.url().optional(),
    LANGSMITH_WORKSPACE_ID: z.uuid().optional(),
    LANGSMITH_AGENT_ID: z
      .string()
      .regex(/^[a-z]([a-z0-9-]{0,61}[a-z0-9])?$/)
      .optional(),
    LANGSMITH_AGENT_ENVIRONMENT: z
      .enum(['local', 'development', 'staging', 'production'])
      .optional()
  })
  .refine((env) => !env.LANGSMITH_TRACING || env.LANGSMITH_API_KEY !== undefined, {
    message: 'LANGSMITH_API_KEY is required when LANGSMITH_TRACING is true',
    path: ['LANGSMITH_API_KEY']
  })
  .refine(
    (env) =>
      (env.LANGSMITH_AGENT_ID === undefined) === (env.LANGSMITH_AGENT_ENVIRONMENT === undefined),
    {
      message: 'LANGSMITH_AGENT_ID and LANGSMITH_AGENT_ENVIRONMENT must be set together',
      path: ['LANGSMITH_AGENT_ENVIRONMENT']
    }
  );

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  return envSchema.parse(
    Object.fromEntries(Object.entries(source).filter(([, value]) => value !== ''))
  );
}
