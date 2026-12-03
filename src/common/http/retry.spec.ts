import { PermanentError, RateLimitError, TransientError } from '../errors/errors';
import { backoffDelay, withRetry } from './retry';

const noSleep = jest.fn(async () => undefined);
const opts = { retries: 3, baseDelayMs: 100, maxDelayMs: 1_000, sleep: noSleep, random: () => 1 };

describe('withRetry', () => {
  beforeEach(() => noSleep.mockClear());

  it('retries transient errors until success', async () => {
    const fn = jest
      .fn()
      .mockRejectedValueOnce(new TransientError('503', 'x', 503))
      .mockRejectedValueOnce(new TransientError('503', 'x', 503))
      .mockResolvedValue('ok');
    await expect(withRetry(fn, opts)).resolves.toBe('ok');
    expect(fn).toHaveBeenCalledTimes(3);
    expect(noSleep.mock.calls).toEqual([[100], [200]]);
  });

  it('does not retry permanent errors', async () => {
    const fn = jest.fn().mockRejectedValue(new PermanentError('400', 'x', 400));
    await expect(withRetry(fn, opts)).rejects.toBeInstanceOf(PermanentError);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('honours Retry-After on rate limit errors (capped at maxDelay)', async () => {
    const fn = jest
      .fn()
      .mockRejectedValueOnce(new RateLimitError('429', 'x', 750))
      .mockRejectedValueOnce(new RateLimitError('429', 'x', 60_000))
      .mockResolvedValue('ok');
    await withRetry(fn, opts);
    expect(noSleep.mock.calls).toEqual([[750], [1_000]]);
  });

  it('gives up after the configured number of retries', async () => {
    const fn = jest.fn().mockRejectedValue(new TransientError('503', 'x', 503));
    await expect(withRetry(fn, opts)).rejects.toBeInstanceOf(TransientError);
    expect(fn).toHaveBeenCalledTimes(4);
  });
});

describe('backoffDelay', () => {
  it('grows exponentially and is capped', () => {
    const max = () => 0.999999;
    expect(backoffDelay(0, 100, 10_000, max)).toBe(99);
    expect(backoffDelay(3, 100, 10_000, max)).toBe(799);
    expect(backoffDelay(20, 100, 10_000, max)).toBe(9_999);
  });

  it('applies full jitter', () => {
    expect(backoffDelay(5, 100, 10_000, () => 0)).toBe(0);
  });
});
