import { RateLimitError } from '../../common/errors/errors';
import { MockAdPlatformClient } from './mock.client';

describe('MockAdPlatformClient', () => {
  it('produces deterministic data for the same account', async () => {
    const a = new MockAdPlatformClient('mock');
    const b = new MockAdPlatformClient('mock');
    const range = { from: '2026-01-01', to: '2026-01-02' };
    expect(await a.getDailyMetrics('acc', range)).toEqual(await b.getDailyMetrics('acc', range));
  });

  it('recovers from injected failures via request-level retries', async () => {
    const rolls = [0, 0, 0.9]; // fail (rate limit), then succeed
    const client = new MockAdPlatformClient('mock', {
      failureRate: 0.5,
      random: () => rolls.shift() ?? 0.9,
      retry: { sleep: async () => undefined },
    });
    await expect(client.listCampaigns('acc')).resolves.toMatchObject({ nextCursor: '5' });
  });

  it('surfaces the error once retries are exhausted', async () => {
    const client = new MockAdPlatformClient('mock', {
      failureRate: 1,
      random: () => 0,
      retry: { retries: 1, sleep: async () => undefined },
    });
    await expect(client.listCampaigns('acc')).rejects.toBeInstanceOf(RateLimitError);
  });
});
