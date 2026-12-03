import { TokenBucket } from './token-bucket';

describe('TokenBucket', () => {
  it('allows bursts up to capacity then refills over time', async () => {
    let now = 0;
    const sleep = jest.fn(async (ms: number) => {
      now += ms;
    });
    const bucket = new TokenBucket(2, 1, () => now, sleep);

    expect(bucket.tryTake()).toBe(true);
    expect(bucket.tryTake()).toBe(true);
    expect(bucket.tryTake()).toBe(false);

    await bucket.take();
    expect(sleep).toHaveBeenCalledWith(1000);
    expect(now).toBe(1000);
  });

  it('drain() forces callers to wait for a refill', () => {
    let now = 0;
    const bucket = new TokenBucket(5, 5, () => now);
    bucket.drain();
    expect(bucket.tryTake()).toBe(false);
    now += 200;
    expect(bucket.tryTake()).toBe(true);
  });
});
