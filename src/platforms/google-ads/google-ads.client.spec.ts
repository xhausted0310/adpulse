import { GoogleAdsClient } from './google-ads.client';

describe('GoogleAdsClient', () => {
  it('sends GAQL with page token and converts cost micros', async () => {
    const fetchFn = jest.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          results: [
            {
              campaign: { id: '9' },
              segments: { date: '2026-01-02' },
              metrics: {
                impressions: '100',
                clicks: '10',
                costMicros: '2500000',
                conversions: 1.6,
              },
            },
          ],
          nextPageToken: 'tok2',
        }),
        { status: 200 },
      ),
    );
    const client = new GoogleAdsClient(
      { developerToken: 'dev', accessToken: 'acc', loginCustomerId: '111' },
      'v19',
      { fetchFn },
    );
    const page = await client.getDailyMetrics(
      '123-456-7890',
      { from: '2026-01-01', to: '2026-01-02' },
      'tok1',
    );

    expect(page.items[0]).toMatchObject({ campaignExternalId: '9', spend: 2.5, conversions: 2 });
    expect(page.nextCursor).toBe('tok2');
    const [url, init] = fetchFn.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://googleads.googleapis.com/v19/customers/1234567890/googleAds:search');
    expect(JSON.parse(init.body as string)).toMatchObject({ pageToken: 'tok1' });
    expect((init.headers as Record<string, string>)['developer-token']).toBe('dev');
  });

  it('rejects malformed dates before building GAQL', async () => {
    const client = new GoogleAdsClient({ developerToken: 'd', accessToken: 'a' }, 'v19', {
      fetchFn: jest.fn(),
    });
    await expect(
      client.getDailyMetrics('1', { from: "2026-01-01' OR 1=1", to: '2026-01-02' }),
    ).rejects.toThrow('Invalid date range');
  });
});
