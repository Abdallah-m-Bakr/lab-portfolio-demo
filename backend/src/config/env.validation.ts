import { z } from 'zod';

/**
 * Typed, validated environment (TASK 2: "Config module reading env (validated,
 * typed)"). Loaded through @nestjs/config (this file is its `validate`
 * callback); real secrets never live in code, only in `.env` (NFR-SEC-003).
 * `${POSTGRES_PASSWORD}` is a compose-level variable; the backend itself only
 * needs `DATABASE_URL`, whose credentials come exclusively from `.env`.
 */

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  BACKEND_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
});

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  corsOrigins: string[];
  databaseUrl: string;
}

let cachedConfig: AppConfig | undefined;

/** ConfigModule callback: validates the merged env and caches the typed config. */
export function validateEnv(config: Record<string, unknown>): {
  NODE_ENV: 'development' | 'test' | 'production';
  BACKEND_PORT: number;
  CORS_ORIGINS: string;
  DATABASE_URL: string;
} {
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  cachedConfig = {
    nodeEnv: parsed.data.NODE_ENV,
    port: parsed.data.BACKEND_PORT,
    corsOrigins: parsed.data.CORS_ORIGINS.split(',')
      .map((origin) => origin.trim())
      .filter((origin) => origin.length > 0),
    databaseUrl: parsed.data.DATABASE_URL,
  };
  return parsed.data;
}

/** Typed accessor for the validated config (available once AppModule booted). */
export function getAppConfig(): AppConfig {
  if (cachedConfig === undefined) {
    throw new Error('Environment not initialized: ConfigModule must run first');
  }
  return cachedConfig;
}
