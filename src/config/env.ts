import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0'])
  .default('false')
  .transform((v) => v === 'true' || v === '1');

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),

  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),

  SYNC_CRON: z.string().default('0 */4 * * *'),
  SYNC_LOOKBACK_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  SYNC_LOCK_TTL_MS: z.coerce.number().int().positive().default(120_000),
  QUEUE_CONCURRENCY: z.coerce.number().int().positive().default(4),

  USE_MOCK_PLATFORMS: bool,

  FACEBOOK_ACCESS_TOKEN: z.string().optional(),
  FACEBOOK_API_VERSION: z.string().default('v21.0'),

  GOOGLE_ADS_DEVELOPER_TOKEN: z.string().optional(),
  GOOGLE_ADS_ACCESS_TOKEN: z.string().optional(),
  GOOGLE_ADS_LOGIN_CUSTOMER_ID: z.string().optional(),
  GOOGLE_ADS_API_VERSION: z.string().default('v19'),

  TIKTOK_ACCESS_TOKEN: z.string().optional(),

  LLM_PROVIDER: z.enum(['claude', 'gemini']).default('claude'),
  ANTHROPIC_API_KEY: z.string().optional(),
  CLAUDE_MODEL: z.string().default('claude-opus-5-5'),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default('gemini-2.5-flash'),

  GOOGLE_SERVICE_ACCOUNT_JSON: z.string().optional(),
  GOOGLE_SHEETS_SPREADSHEET_ID: z.string().optional(),
  AIRTABLE_API_KEY: z.string().optional(),
  AIRTABLE_BASE_ID: z.string().optional(),
  AIRTABLE_TABLE_NAME: z.string().default('CampaignMetrics'),

  AWS_REGION: z.string().default('eu-central-1'),
  S3_REPORTS_BUCKET: z.string().optional(),
});

export type Env = z.infer<typeof envSchema>;

/** Used by ConfigModule.forRoot({ validate }) — fails fast on boot with a readable error. */
export function validateEnv(raw: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(
    Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, v === '' ? undefined : v])),
  );
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment configuration:\n${issues.join('\n')}`);
  }
  return parsed.data;
}
