import { Inject, Injectable } from '@nestjs/common';
import { and, between, eq, sql } from 'drizzle-orm';
import { DB } from '../database/database.constants';
import type { Database } from '../database/database.module';
import { adAccounts, campaignDailyMetrics, campaigns } from '../database/schema';
import type { DateRange } from '../platforms/ad-platform.interface';
import { CampaignTotals, withDerivedMetrics } from './kpi';

export interface CampaignReportRow extends CampaignTotals {
  accountId: string;
  platform: string;
  campaignId: string;
  campaignExternalId: string;
  campaignName: string;
  status: string;
}

@Injectable()
export class ReportsService {
  constructor(@Inject(DB) private readonly db: Database) {}

  /** Per-campaign totals for a period, optionally limited to one account. */
  async campaignReport(range: DateRange, accountId?: string): Promise<CampaignReportRow[]> {
    const rows = await this.db
      .select({
        accountId: adAccounts.id,
        platform: adAccounts.platform,
        campaignId: campaigns.id,
        campaignExternalId: campaigns.externalId,
        campaignName: campaigns.name,
        status: campaigns.status,
        impressions: sql<string>`sum(${campaignDailyMetrics.impressions})`,
        clicks: sql<string>`sum(${campaignDailyMetrics.clicks})`,
        spend: sql<string>`sum(${campaignDailyMetrics.spend})`,
        conversions: sql<string>`sum(${campaignDailyMetrics.conversions})`,
        installs: sql<string>`sum(${campaignDailyMetrics.installs})`,
      })
      .from(campaignDailyMetrics)
      .innerJoin(campaigns, eq(campaigns.id, campaignDailyMetrics.campaignId))
      .innerJoin(adAccounts, eq(adAccounts.id, campaigns.accountId))
      .where(
        and(
          between(campaignDailyMetrics.date, range.from, range.to),
          accountId ? eq(adAccounts.id, accountId) : undefined,
        ),
      )
      .groupBy(
        adAccounts.id,
        adAccounts.platform,
        campaigns.id,
        campaigns.externalId,
        campaigns.name,
        campaigns.status,
      )
      .orderBy(sql`sum(${campaignDailyMetrics.spend}) desc`);

    return rows.map((r) => ({
      ...r,
      ...withDerivedMetrics({
        impressions: Number(r.impressions),
        clicks: Number(r.clicks),
        spend: Number(r.spend),
        conversions: Number(r.conversions),
        installs: Number(r.installs),
      }),
    }));
  }
}
