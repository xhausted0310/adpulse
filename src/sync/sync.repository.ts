import { Inject, Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { DB } from '../database/database.constants';
import type { Database } from '../database/database.module';
import {
  AdAccount,
  adAccounts,
  campaignDailyMetrics,
  campaigns,
  SyncErrorEntry,
  SyncRun,
  syncRuns,
} from '../database/schema';
import type { DateRange, RawCampaign, RawDailyMetric } from '../platforms/ad-platform.interface';

export interface MetricRow extends Omit<RawDailyMetric, 'campaignExternalId'> {
  campaignId: string;
}

export interface RunPatch {
  status: SyncRun['status'];
  pagesFetched: number;
  rowsUpserted: number;
  errors: SyncErrorEntry[];
}

/** All SQL used by the sync lives here so SyncService can be unit-tested with a fake. */
@Injectable()
export class SyncRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  async findAccount(id: string): Promise<AdAccount | undefined> {
    const [row] = await this.db.select().from(adAccounts).where(eq(adAccounts.id, id));
    return row;
  }

  /**
   * Claims a run row for the idempotency key. A run that already succeeded is
   * returned as-is (caller short-circuits); a failed/partial run is reset and reused.
   */
  async startRun(
    accountId: string,
    idempotencyKey: string,
    range: DateRange,
  ): Promise<{ run: SyncRun; alreadyDone: boolean }> {
    const [inserted] = await this.db
      .insert(syncRuns)
      .values({ accountId, idempotencyKey, dateFrom: range.from, dateTo: range.to })
      .onConflictDoNothing({ target: syncRuns.idempotencyKey })
      .returning();
    if (inserted) return { run: inserted, alreadyDone: false };

    const [existing] = await this.db
      .select()
      .from(syncRuns)
      .where(eq(syncRuns.idempotencyKey, idempotencyKey));
    if (existing.status === 'succeeded') return { run: existing, alreadyDone: true };

    const [reset] = await this.db
      .update(syncRuns)
      .set({ status: 'running', errors: [], startedAt: new Date(), finishedAt: null })
      .where(eq(syncRuns.id, existing.id))
      .returning();
    return { run: reset, alreadyDone: false };
  }

  async upsertCampaigns(accountId: string, items: RawCampaign[]): Promise<Map<string, string>> {
    if (items.length === 0) return new Map();
    const rows = await this.db
      .insert(campaigns)
      .values(
        items.map((c) => ({
          accountId,
          externalId: c.externalId,
          name: c.name,
          status: c.status,
          objective: c.objective,
        })),
      )
      .onConflictDoUpdate({
        target: [campaigns.accountId, campaigns.externalId],
        set: {
          name: sql`excluded.name`,
          status: sql`excluded.status`,
          objective: sql`excluded.objective`,
          updatedAt: sql`now()`,
        },
      })
      .returning({ id: campaigns.id, externalId: campaigns.externalId });
    return new Map(rows.map((r) => [r.externalId, r.id]));
  }

  async campaignIdMap(accountId: string): Promise<Map<string, string>> {
    const rows = await this.db
      .select({ id: campaigns.id, externalId: campaigns.externalId })
      .from(campaigns)
      .where(eq(campaigns.accountId, accountId));
    return new Map(rows.map((r) => [r.externalId, r.id]));
  }

  /** ON CONFLICT (campaign_id, date) DO UPDATE — re-syncing the same window is a no-op in effect. */
  async upsertMetrics(rows: MetricRow[]): Promise<number> {
    if (rows.length === 0) return 0;
    await this.db
      .insert(campaignDailyMetrics)
      .values(rows.map((r) => ({ ...r, spend: r.spend.toFixed(4) })))
      .onConflictDoUpdate({
        target: [campaignDailyMetrics.campaignId, campaignDailyMetrics.date],
        set: {
          impressions: sql`excluded.impressions`,
          clicks: sql`excluded.clicks`,
          spend: sql`excluded.spend`,
          conversions: sql`excluded.conversions`,
          installs: sql`excluded.installs`,
          syncedAt: sql`now()`,
        },
      });
    return rows.length;
  }

  async finishRun(runId: string, accountId: string, patch: RunPatch): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .update(syncRuns)
        .set({ ...patch, finishedAt: new Date() })
        .where(and(eq(syncRuns.id, runId)));
      if (patch.status !== 'failed') {
        await tx
          .update(adAccounts)
          .set({ lastSyncedAt: new Date() })
          .where(eq(adAccounts.id, accountId));
      }
    });
  }
}
