import { PermanentError, RateLimitError } from '../errors/errors';
import { HttpClient } from './http-client';

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });

describe('HttpClient', () => {
  const sleep = jest.fn(async () => undefined);

  it('retries a 429 using Retry-After, then succeeds', async () => {
    const fetchFn = jest
      .fn()
      .mockResolvedValueOnce(json(429, { error: 'slow down' }, { 'retry-after': '3' }))
      .mockResolvedValueOnce(json(200, { ok: true }));
    const client = new HttpClient({ provider: 'test', fetchFn, retry: { sleep } });

    await expect(
      client.request({ url: 'https://api.test/x', query: { a: 1, b: undefined } }),
    ).resolves.toEqual({ ok: true });
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(fetchFn.mock.calls[0][0]).toBe('https://api.test/x?a=1');
    expect(sleep).toHaveBeenCalledWith(3000);
  });

  it('fails fast on 4xx', async () => {
    const fetchFn = jest.fn().mockResolvedValue(json(400, { error: 'bad' }));
    const client = new HttpClient({ provider: 'test', fetchFn, retry: { sleep } });
    await expect(client.request({ url: 'https://api.test/x' })).rejects.toBeInstanceOf(
      PermanentError,
    );
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('treats throttling signalled in the body as a rate limit', async () => {
    const fetchFn = jest.fn().mockResolvedValue(json(200, { code: 40100 }));
    const client = new HttpClient({
      provider: 'test',
      fetchFn,
      retry: { retries: 0, sleep },
      detectThrottle: (_s, body) => ((body as { code: number }).code === 40100 ? 1000 : undefined),
    });
    await expect(client.request({ url: 'https://api.test/x' })).rejects.toBeInstanceOf(
      RateLimitError,
    );
  });

  it('wraps network errors as transient and retries them', async () => {
    const fetchFn = jest
      .fn()
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(json(200, [1]));
    const client = new HttpClient({ provider: 'test', fetchFn, retry: { sleep } });
    await expect(client.request({ url: 'https://api.test/x' })).resolves.toEqual([1]);
  });

  it('reports each call to onRequest', async () => {
    const onRequest = jest.fn();
    const fetchFn = jest.fn().mockResolvedValue(json(200, {}));
    await new HttpClient({ provider: 'p', fetchFn, onRequest }).request({
      url: 'https://api.test/x',
    });
    expect(onRequest).toHaveBeenCalledWith('p', 200, expect.any(Number));
  });
});
