import { HttpClient, HttpClientOptions } from '../../common/http/http-client';
import { TokenBucket } from '../../common/http/token-bucket';
import type {
  AdPlatformClient,
  DateRange,
  Page,
  RawCampaign,
  RawDailyMetric,
} from '../ad-platform.interface';

interface FbPaging {
  cursors?: { after?: string };
  next?: string;
}
interface FbList<T> {
  data: T[];
  paging?: FbPaging;
}
interface FbCampaign {
  id: string;
  name: string;
  status: string;
  objective?: string;
}
interface FbAction {
  action_type: string;
  value: string;
}
interface FbInsight {
  campaign_id: string;
  date_start: string;
  impressions?: string;
  clicks?: string;
  spend?: string;
  actions?: FbAction[];
}

/** Graph API error codes that mean "throttled" even though HTTP status is 400/403. */
const FB_THROTTLE_CODES = new Set([
  4, 17, 32, 613, 80000, 80001, 80002, 80003, 80004, 80005, 80006, 80008, 80009, 80014,
]);

export function detectFacebookThrottle(_status: number, body: unknown): number | undefined {
  const code = (body as { error?: { code?: number } } | undefined)?.error?.code;
  return code !== undefined && FB_THROTTLE_CODES.has(code) ? 60_000 : undefined;
}

const sumActions = (actions: FbAction[] | undefined, types: string[]) =>
  (actions ?? [])
    .filter((a) => types.includes(a.action_type))
    .reduce((s, a) => s + Number(a.value), 0);

export class FacebookClient implements AdPlatformClient {
  readonly platform = 'facebook' as const;
  private readonly http: HttpClient;
  private readonly base: string;

  constructor(
    private readonly accessToken: string,
    apiVersion: string,
    httpOpts: Partial<HttpClientOptions> = {},
  ) {
    this.base = `https://graph.facebook.com/${apiVersion}`;
    this.http = new HttpClient({
      provider: 'facebook',
      limiter: new TokenBucket(10, 5),
      detectThrottle: detectFacebookThrottle,
      ...httpOpts,
    });
  }

  async listCampaigns(accountId: string, cursor?: string): Promise<Page<RawCampaign>> {
    const res = await this.http.request<FbList<FbCampaign>>({
      url: `${this.base}/act_${accountId}/campaigns`,
      query: {
        fields: 'id,name,status,objective',
        limit: 100,
        after: cursor,
        access_token: this.accessToken,
      },
    });
    return {
      items: res.data.map((c) => ({
        externalId: c.id,
        name: c.name,
        status: c.status,
        objective: c.objective,
      })),
      nextCursor: res.paging?.next ? res.paging.cursors?.after : undefined,
    };
  }

  async getDailyMetrics(
    accountId: string,
    range: DateRange,
    cursor?: string,
  ): Promise<Page<RawDailyMetric>> {
    const res = await this.http.request<FbList<FbInsight>>({
      url: `${this.base}/act_${accountId}/insights`,
      query: {
        level: 'campaign',
        time_increment: 1,
        time_range: JSON.stringify({ since: range.from, until: range.to }),
        fields: 'campaign_id,impressions,clicks,spend,actions',
        limit: 500,
        after: cursor,
        access_token: this.accessToken,
      },
    });
    return {
      items: res.data.map((r) => ({
        campaignExternalId: r.campaign_id,
        date: r.date_start,
        impressions: Number(r.impressions ?? 0),
        clicks: Number(r.clicks ?? 0),
        spend: Number(r.spend ?? 0),
        conversions: sumActions(r.actions, ['purchase', 'lead', 'complete_registration']),
        installs: sumActions(r.actions, ['mobile_app_install', 'app_install']),
      })),
      nextCursor: res.paging?.next ? res.paging.cursors?.after : undefined,
    };
  }
}
