import type { Platform } from '../database/schema';

export interface DateRange {
  /** Inclusive, YYYY-MM-DD */
  from: string;
  /** Inclusive, YYYY-MM-DD */
  to: string;
}

export interface RawCampaign {
  externalId: string;
  name: string;
  status: string;
  objective?: string;
}

export interface RawDailyMetric {
  campaignExternalId: string;
  date: string;
  impressions: number;
  clicks: number;
  spend: number;
  conversions: number;
  installs: number;
}

export interface Page<T> {
  items: T[];
  /** Opaque cursor; undefined when this is the last page. */
  nextCursor?: string;
}

/**
 * Common contract for every ad network. Each implementation hides its own
 * pagination style (cursor / page token / page number) behind an opaque cursor.
 */
export interface AdPlatformClient {
  readonly platform: Platform;
  listCampaigns(accountExternalId: string, cursor?: string): Promise<Page<RawCampaign>>;
  getDailyMetrics(
    accountExternalId: string,
    range: DateRange,
    cursor?: string,
  ): Promise<Page<RawDailyMetric>>;
}

export const AD_PLATFORM_CLIENTS = Symbol('AD_PLATFORM_CLIENTS');
