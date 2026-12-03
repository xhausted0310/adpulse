import {
  bigint,
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const platformEnum = pgEnum('ad_platform', ['facebook', 'google_ads', 'tiktok', 'mock']);
export const syncStatusEnum = pgEnum('sync_status', ['running', 'succeeded', 'partial', 'failed']);
export const exportTargetEnum = pgEnum('export_target', ['google_sheets', 'airtable', 's3']);

export const adAccounts = pgTable(
  'ad_accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    platform: platformEnum('platform').notNull(),
    externalId: text('external_id').notNull(),
    name: text('name').notNull(),
    currency: text('currency').notNull().default('USD'),
    isActive: boolean('is_active').notNull().default(true),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('ad_accounts_platform_external_uq').on(t.platform, t.externalId)],
);

export const campaigns = pgTable(
  'campaigns',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adAccounts.id, { onDelete: 'cascade' }),
    externalId: text('external_id').notNull(),
    name: text('name').notNull(),
    status: text('status').notNull(),
    objective: text('objective'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('campaigns_account_external_uq').on(t.accountId, t.externalId)],
);

/**
 * One row per campaign per day. The composite PK makes the sync idempotent:
 * re-fetching the same window upserts instead of duplicating.
 */
export const campaignDailyMetrics = pgTable(
  'campaign_daily_metrics',
  {
    campaignId: uuid('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    date: date('date').notNull(),
    impressions: bigint('impressions', { mode: 'number' }).notNull().default(0),
    clicks: bigint('clicks', { mode: 'number' }).notNull().default(0),
    spend: numeric('spend', { precision: 14, scale: 4 }).notNull().default('0'),
    conversions: integer('conversions').notNull().default(0),
    installs: integer('installs').notNull().default(0),
    syncedAt: timestamp('synced_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.campaignId, t.date] }), index('metrics_date_idx').on(t.date)],
);

export interface SyncErrorEntry {
  scope: string;
  message: string;
  retryable: boolean;
}

export const syncRuns = pgTable(
  'sync_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adAccounts.id, { onDelete: 'cascade' }),
    idempotencyKey: text('idempotency_key').notNull(),
    status: syncStatusEnum('status').notNull().default('running'),
    dateFrom: date('date_from').notNull(),
    dateTo: date('date_to').notNull(),
    pagesFetched: integer('pages_fetched').notNull().default(0),
    rowsUpserted: integer('rows_upserted').notNull().default(0),
    errors: jsonb('errors').$type<SyncErrorEntry[]>().notNull().default([]),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('sync_runs_idem_uq').on(t.idempotencyKey),
    index('sync_runs_account_idx').on(t.accountId),
  ],
);

/** Versioned prompt templates; every insight records which version produced it. */
export const promptVersions = pgTable(
  'prompt_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    version: integer('version').notNull(),
    system: text('system').notNull(),
    template: text('template').notNull(),
    checksum: text('checksum').notNull(),
    isActive: boolean('is_active').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('prompt_versions_name_version_uq').on(t.name, t.version)],
);

export const insights = pgTable(
  'insights',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adAccounts.id, { onDelete: 'cascade' }),
    promptName: text('prompt_name').notNull(),
    promptVersion: integer('prompt_version').notNull(),
    provider: text('provider').notNull(),
    model: text('model').notNull(),
    periodFrom: date('period_from').notNull(),
    periodTo: date('period_to').notNull(),
    payload: jsonb('payload').notNull(),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('insights_account_idx').on(t.accountId)],
);

export const exportRuns = pgTable(
  'export_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    target: exportTargetEnum('target').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    status: syncStatusEnum('status').notNull().default('running'),
    rows: integer('rows').notNull().default(0),
    error: text('error'),
    location: text('location'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('export_runs_idem_uq').on(t.idempotencyKey)],
);

export type AdAccount = typeof adAccounts.$inferSelect;
export type Campaign = typeof campaigns.$inferSelect;
export type SyncRun = typeof syncRuns.$inferSelect;
export type PromptVersion = typeof promptVersions.$inferSelect;
export type Insight = typeof insights.$inferSelect;
export type Platform = (typeof platformEnum.enumValues)[number];
