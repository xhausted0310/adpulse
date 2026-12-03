import { PermanentError } from '../../common/errors/errors';
import { TikTokClient } from './tiktok.client';

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

describe('TikTokClient', () => {
  it('turns page numbers into cursors', async () => {
    const fetchFn = jest.fn().mockResolvedValue(
      ok({
        code: 0,
        message: 'OK',
        data: {
          list: [{ campaign_id: '1', campaign_name: 'A', operation_status: 'ENABLE' }],
          page_info: { page: 1, total_page: 3 },
        },
      }),
    );
    const page = await new TikTokClient('t', { fetchFn }).listCampaigns('adv');
    expect(page.nextCursor).toBe('2');
    expect(page.items[0]).toEqual({
      externalId: '1',
      name: 'A',
      status: 'ENABLE',
      objective: undefined,
    });
  });

  it('retries the business-level rate limit code, then succeeds', async () => {
    const fetchFn = jest
      .fn()
      .mockResolvedValueOnce(ok({ code: 40100, message: 'Too many requests' }))
      .mockResolvedValueOnce(
        ok({ code: 0, message: 'OK', data: { list: [], page_info: { page: 1, total_page: 1 } } }),
      );
    const client = new TikTokClient('t', { fetchFn, retry: { sleep: async () => undefined } });
    const page = await client.listCampaigns('adv');
    expect(page.nextCursor).toBeUndefined();
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('treats other non-zero codes as permanent', async () => {
    const fetchFn = jest.fn().mockResolvedValue(ok({ code: 40001, message: 'bad advertiser' }));
    await expect(new TikTokClient('t', { fetchFn }).listCampaigns('adv')).rejects.toBeInstanceOf(
      PermanentError,
    );
  });
});
