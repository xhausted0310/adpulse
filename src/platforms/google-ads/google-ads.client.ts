import { HttpClient, HttpClientOptions } from '../../common/http/http-client';
import { TokenBucket } from '../../common/http/token-bucket';
import type {
  AdPlatformClient,
  DateRange,
  Page,
  RawCampaign,
  RawDailyMetric,
} from '../ad-platform.interface';

interface GadsSearchResponse<T> {
  results?: T[];
  nextPageToken?: string;
}
interface GadsCampaignRow {
  campaign: { id: string; name: string; status: string; advertisingChannelType?: string };
}
interface GadsMetricRow {
  campaign: { id: string };
  segments: { date: string };
  metrics: {
    impressions?: string;
    clicks?: string;
    costMicros?: string;
    conversions?: number;
    allConversions?: number;
  };
}

export interface GoogleAdsCredentials {
  developerToken: string;
  accessToken: string;
  loginCustomerId?: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Uses the REST `googleAds:search` endpoint with GAQL and page tokens. */
export class GoogleAdsClient implements AdPlatformClient {
  readonly platform = 'google_ads' as const;
  private readonly http: HttpClient;
  private readonly base: string;

  constructor(
    private readonly creds: GoogleAdsCredentials,
    apiVersion: string,
    httpOpts: Partial<HttpClientOptions> = {},
  ) {
    this.base = `https://googleads.googleapis.com/${apiVersion}`;
    this.http = new HttpClient({
      provider: 'google_ads',
      limiter: new TokenBucket(5, 2),
      ...httpOpts,
    });
  }

  private search<T>(customerId: string, query: string, pageToken?: string) {
    return this.http.request<GadsSearchResponse<T>>({
      method: 'POST',
      url: `${this.base}/customers/${customerId.replace(/-/g, '')}/googleAds:search`,
      headers: {
        authorization: `Bearer ${this.creds.accessToken}`,
        'developer-token': this.creds.developerToken,
        ...(this.creds.loginCustomerId ? { 'login-customer-id': this.creds.loginCustomerId } : {}),
      },
      body: { query, ...(pageToken ? { pageToken } : {}) },
    });
  }

  async listCampaigns(customerId: string, cursor?: string): Promise<Page<RawCampaign>> {
    const res = await this.search<GadsCampaignRow>(
      customerId,
      'SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type FROM campaign',
      cursor,
    );
    return {
      items: (res.results ?? []).map(({ campaign: c }) => ({
        externalId: c.id,
        name: c.name,
        status: c.status,
        objective: c.advertisingChannelType,
      })),
      nextCursor: res.nextPageToken || undefined,
    };
  }

  async getDailyMetrics(
    customerId: string,
    range: DateRange,
    cursor?: string,
  ): Promise<Page<RawDailyMetric>> {
    if (!ISO_DATE.test(range.from) || !ISO_DATE.test(range.to))
      throw new Error('Invalid date range');
    const res = await this.search<GadsMetricRow>(
      customerId,
      `SELECT campaign.id, segments.date, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions
       FROM campaign WHERE segments.date BETWEEN '${range.from}' AND '${range.to}'`,
      cursor,
    );
    return {
      items: (res.results ?? []).map((r) => ({
        campaignExternalId: r.campaign.id,
        date: r.segments.date,
        impressions: Number(r.metrics.impressions ?? 0),
        clicks: Number(r.metrics.clicks ?? 0),
        spend: Number(r.metrics.costMicros ?? 0) / 1_000_000,
        conversions: Math.round(r.metrics.conversions ?? 0),
        installs: 0,
      })),
      nextCursor: res.nextPageToken || undefined,
    };
  }
}
