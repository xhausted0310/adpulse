import { RateLimitError } from '../../common/errors/errors';
import { detectFacebookThrottle, FacebookClient } from './facebook.client';

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

describe('FacebookClient', () => {
  it('maps insights and exposes the "after" cursor only when a next page exists', async () => {
    const fetchFn = jest.fn().mockResolvedValue(
      ok({
        data: [
          {
            campaign_id: '42',
            date_start: '2026-01-01',
            impressions: '1000',
            clicks: '50',
            spend: '12.34',
            actions: [
              { action_type: 'purchase', value: '3' },
              { action_type: 'mobile_app_install', value: '7' },
            ],
          },
        ],
        paging: { cursors: { after: 'AFTER' }, next: 'https://graph...' },
      }),
    );
    const client = new FacebookClient('token', 'v21.0', { fetchFn });
    const page = await client.getDailyMetrics('123', { from: '2026-01-01', to: '2026-01-01' });

    expect(page.items).toEqual([
      {
        campaignExternalId: '42',
        date: '2026-01-01',
        impressions: 1000,
        clicks: 50,
        spend: 12.34,
        conversions: 3,
        installs: 7,
      },
    ]);
    expect(page.nextCursor).toBe('AFTER');
    const url = new URL(fetchFn.mock.calls[0][0] as string);
    expect(url.pathname).toBe('/v21.0/act_123/insights');
    expect(url.searchParams.get('time_increment')).toBe('1');
  });

  it('has no next cursor on the last page', async () => {
    const fetchFn = jest
      .fn()
      .mockResolvedValue(ok({ data: [], paging: { cursors: { after: 'X' } } }));
    const page = await new FacebookClient('t', 'v21.0', { fetchFn }).listCampaigns('1');
    expect(page.nextCursor).toBeUndefined();
  });

  it('detects Graph API throttling error codes', () => {
    expect(detectFacebookThrottle(400, { error: { code: 17 } })).toBe(60_000);
    expect(detectFacebookThrottle(400, { error: { code: 100 } })).toBeUndefined();
  });

  it('surfaces throttling as RateLimitError', async () => {
    const fetchFn = jest
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ error: { code: 4 } }), { status: 400 }));
    const client = new FacebookClient('t', 'v21.0', { fetchFn, retry: { retries: 0 } });
    await expect(client.listCampaigns('1')).rejects.toBeInstanceOf(RateLimitError);
  });
});
