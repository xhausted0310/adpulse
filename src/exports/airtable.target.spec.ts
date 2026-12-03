import { MetricsService } from '../common/metrics/metrics.service';
import type { AppConfig } from '../config/app-config.service';
import type { CampaignReportRow } from '../reports/reports.service';
import { AirtableTarget } from './airtable.target';

const row = (i: number): CampaignReportRow => ({
  accountId: 'a',
  platform: 'facebook',
  campaignId: `c${i}`,
  campaignExternalId: `e${i}`,
  campaignName: `C${i}`,
  status: 'ACTIVE',
  impressions: 1,
  clicks: 1,
  spend: 1,
  conversions: 1,
  installs: 0,
  ctr: 1,
  cpc: 1,
  cpa: 1,
  cpi: null,
});

describe('AirtableTarget', () => {
  const config = {
    get: (k: string) =>
      ({ AIRTABLE_API_KEY: 'k', AIRTABLE_BASE_ID: 'b', AIRTABLE_TABLE_NAME: 'T' })[k],
  } as unknown as AppConfig;

  it('upserts in batches of 10 and reports failed batches without aborting the rest', async () => {
    const target = new AirtableTarget(config, new MetricsService());
    const fetchFn = jest
      .fn()
      .mockResolvedValueOnce(new Response('{}', { status: 200 }))
      .mockResolvedValueOnce(new Response('{"error":"INVALID"}', { status: 422 }))
      .mockResolvedValueOnce(new Response('{}', { status: 200 }));
    // swap the underlying fetch
    (target as unknown as { http: { opts: { fetchFn: unknown } } }).http = new (jest.requireActual(
      '../common/http/http-client',
    ).HttpClient)({
      provider: 'airtable',
      fetchFn,
    });

    const out = await target.write(
      Array.from({ length: 25 }, (_, i) => row(i)),
      { from: '2026-01-01', to: '2026-01-07' },
    );

    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(out.rowsWritten).toBe(15);
    expect(out.failedBatches).toEqual([{ index: 1, error: expect.stringContaining('422') }]);
    const body = JSON.parse((fetchFn.mock.calls[0][1] as RequestInit).body as string);
    expect(body.performUpsert).toEqual({ fieldsToMergeOn: ['Key'] });
    expect(body.records).toHaveLength(10);
    expect(body.records[0].fields.Key).toBe('c0:2026-01-01:2026-01-07');
  });
});
