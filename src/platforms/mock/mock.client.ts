import { RateLimitError, TransientError } from '../../common/errors/errors';
import { RetryOptions, withRetry } from '../../common/http/retry';
import type { Platform } from '../../database/schema';
import type {
  AdPlatformClient,
  DateRange,
  Page,
  RawCampaign,
  RawDailyMetric,
} from '../ad-platform.interface';

/** Deterministic PRNG so the same account always yields the same fake data. */
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function eachDay(range: DateRange): string[] {
  const days: string[] = [];
  for (
    let d = new Date(`${range.from}T00:00:00Z`);
    d <= new Date(`${range.to}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1)
  ) {
    days.push(d.toISOString().slice(0, 10));
  }
  return days;
}

export interface MockOptions {
  campaignsPerAccount?: number;
  pageSize?: number;
  /** Probability (0..1) that any call fails with a 429 or 5xx — exercises retry logic. */
  failureRate?: number;
  random?: () => number;
  /** Same request-level retry policy real clients get from HttpClient. */
  retry?: Partial<RetryOptions>;
}

/**
 * Fake ad network used for local development and demos. Behaves like a real
 * cursor-paginated API, including random throttling and server errors.
 */
export class MockAdPlatformClient implements AdPlatformClient {
  private readonly campaignsPerAccount: number;
  private readonly pageSize: number;
  private readonly failureRate: number;
  private readonly random: () => number;
  private readonly retry: RetryOptions;

  constructor(
    readonly platform: Platform,
    opts: MockOptions = {},
  ) {
    this.campaignsPerAccount = opts.campaignsPerAccount ?? 12;
    this.pageSize = opts.pageSize ?? 5;
    this.failureRate = opts.failureRate ?? 0;
    this.random = opts.random ?? Math.random;
    this.retry = { retries: 4, baseDelayMs: 50, maxDelayMs: 500, ...opts.retry };
  }

  private maybeFail(): void {
    if (this.random() >= this.failureRate) return;
    if (this.random() < 0.5)
      throw new RateLimitError('mock throttled', `mock:${this.platform}`, 200);
    throw new TransientError('mock 503', `mock:${this.platform}`, 503);
  }

  private campaignsFor(accountId: string): RawCampaign[] {
    const rnd = mulberry32(hash(`${this.platform}:${accountId}`));
    const objectives = ['CONVERSIONS', 'APP_INSTALLS', 'TRAFFIC', 'REACH'];
    return Array.from({ length: this.campaignsPerAccount }, (_, i) => ({
      externalId: `${accountId}-c${i + 1}`,
      name: `${this.platform.toUpperCase()} Campaign ${i + 1}`,
      status: rnd() > 0.2 ? 'ACTIVE' : 'PAUSED',
      objective: objectives[Math.floor(rnd() * objectives.length)],
    }));
  }

  private slice<T>(all: T[], cursor?: string): Page<T> {
    const offset = cursor ? Number(cursor) : 0;
    const next = offset + this.pageSize;
    return {
      items: all.slice(offset, next),
      nextCursor: next < all.length ? String(next) : undefined,
    };
  }

  async listCampaigns(accountId: string, cursor?: string): Promise<Page<RawCampaign>> {
    return withRetry(async () => {
      this.maybeFail();
      return this.slice(this.campaignsFor(accountId), cursor);
    }, this.retry);
  }

  async getDailyMetrics(
    accountId: string,
    range: DateRange,
    cursor?: string,
  ): Promise<Page<RawDailyMetric>> {
    await withRetry(async () => this.maybeFail(), this.retry);
    const rows: RawDailyMetric[] = [];
    for (const c of this.campaignsFor(accountId)) {
      for (const date of eachDay(range)) {
        const rnd = mulberry32(hash(`${c.externalId}:${date}`));
        const impressions = Math.floor(5_000 + rnd() * 50_000);
        const clicks = Math.floor(impressions * (0.005 + rnd() * 0.03));
        rows.push({
          campaignExternalId: c.externalId,
          date,
          impressions,
          clicks,
          spend: Math.round(clicks * (0.2 + rnd() * 1.5) * 100) / 100,
          conversions: Math.floor(clicks * rnd() * 0.08),
          installs: c.objective === 'APP_INSTALLS' ? Math.floor(clicks * rnd() * 0.2) : 0,
        });
      }
    }
    return this.slice(rows, cursor);
  }
}
