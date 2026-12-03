import { PermanentError, RateLimitError } from '../../common/errors/errors';
import { HttpClient, HttpClientOptions } from '../../common/http/http-client';
import { TokenBucket } from '../../common/http/token-bucket';
import type {
  AdPlatformClient,
  DateRange,
  Page,
  RawCampaign,
  RawDailyMetric,
} from '../ad-platform.interface';

interface TtEnvelope<T> {
  code: number;
  message: string;
  data?: { list: T[]; page_info: { page: number; total_page: number } };
}
interface TtCampaign {
  campaign_id: string;
  campaign_name: string;
  operation_status: string;
  objective_type?: string;
}
interface TtReportRow {
  dimensions: { campaign_id: string; stat_time_day: string };
  metrics: {
    spend: string;
    impressions: string;
    clicks: string;
    conversion: string;
    app_install?: string;
  };
}

const TT_RATE_LIMIT_CODE = 40100;

/**
 * TikTok returns HTTP 200 with a business `code` for every outcome and uses
 * page-number pagination; the page number is encoded as the opaque cursor.
 */
export class TikTokClient implements AdPlatformClient {
  readonly platform = 'tiktok' as const;
  private readonly http: HttpClient;
  private readonly base = 'https://business-api.tiktok.com/open_api/v1.3';

  constructor(
    private readonly accessToken: string,
    httpOpts: Partial<HttpClientOptions> = {},
  ) {
    this.http = new HttpClient({
      provider: 'tiktok',
      limiter: new TokenBucket(10, 10),
      detectThrottle: (_s, body) =>
        (body as TtEnvelope<unknown>)?.code === TT_RATE_LIMIT_CODE ? 1_000 : undefined,
      ...httpOpts,
    });
  }

  private async get<T>(
    path: string,
    query: Record<string, string | number>,
  ): Promise<NonNullable<TtEnvelope<T>['data']>> {
    const res = await this.http.request<TtEnvelope<T>>({
      url: `${this.base}${path}`,
      headers: { 'Access-Token': this.accessToken },
      query,
    });
    if (res.code === TT_RATE_LIMIT_CODE) throw new RateLimitError(res.message, 'tiktok', 1_000);
    if (res.code !== 0 || !res.data)
      throw new PermanentError(`tiktok code ${res.code}: ${res.message}`, 'tiktok');
    return res.data;
  }

  private static nextCursor(info: { page: number; total_page: number }): string | undefined {
    return info.page < info.total_page ? String(info.page + 1) : undefined;
  }

  async listCampaigns(advertiserId: string, cursor?: string): Promise<Page<RawCampaign>> {
    const data = await this.get<TtCampaign>('/campaign/get/', {
      advertiser_id: advertiserId,
      page: cursor ?? '1',
      page_size: 100,
    });
    return {
      items: data.list.map((c) => ({
        externalId: c.campaign_id,
        name: c.campaign_name,
        status: c.operation_status,
        objective: c.objective_type,
      })),
      nextCursor: TikTokClient.nextCursor(data.page_info),
    };
  }

  async getDailyMetrics(
    advertiserId: string,
    range: DateRange,
    cursor?: string,
  ): Promise<Page<RawDailyMetric>> {
    const data = await this.get<TtReportRow>('/report/integrated/get/', {
      advertiser_id: advertiserId,
      report_type: 'BASIC',
      data_level: 'AUCTION_CAMPAIGN',
      dimensions: JSON.stringify(['campaign_id', 'stat_time_day']),
      metrics: JSON.stringify(['spend', 'impressions', 'clicks', 'conversion', 'app_install']),
      start_date: range.from,
      end_date: range.to,
      page: cursor ?? '1',
      page_size: 500,
    });
    return {
      items: data.list.map((r) => ({
        campaignExternalId: r.dimensions.campaign_id,
        date: r.dimensions.stat_time_day.slice(0, 10),
        impressions: Number(r.metrics.impressions),
        clicks: Number(r.metrics.clicks),
        spend: Number(r.metrics.spend),
        conversions: Number(r.metrics.conversion),
        installs: Number(r.metrics.app_install ?? 0),
      })),
      nextCursor: TikTokClient.nextCursor(data.page_info),
    };
  }
}
