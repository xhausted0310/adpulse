import { FakeRedis } from '../../test-utils/fake-redis';
import { LockNotAcquiredError, RedisLockService } from './redis-lock.service';

describe('RedisLockService', () => {
  let redis: FakeRedis;
  let locks: RedisLockService;

  beforeEach(() => {
    redis = new FakeRedis();
    locks = new RedisLockService(redis.asRedis());
  });

  it('grants the lock to only one holder', async () => {
    const a = await locks.acquire('acc-1', 1000);
    const b = await locks.acquire('acc-1', 1000);
    expect(a).not.toBeNull();
    expect(b).toBeNull();
  });

  it('does not release a lock owned by someone else', async () => {
    const a = (await locks.acquire('acc-1', 1000))!;
    redis.now += 1001; // a's lock expires
    const b = (await locks.acquire('acc-1', 1000))!;
    expect(await locks.release(a)).toBe(false);
    expect(await locks.acquire('acc-1', 1000)).toBeNull(); // still held by b
    expect(await locks.release(b)).toBe(true);
  });

  it('extend() only works for the owner', async () => {
    const a = (await locks.acquire('k', 1000))!;
    expect(await locks.extend(a, 5000)).toBe(true);
    expect(await locks.extend({ ...a, token: 'other' }, 5000)).toBe(false);
  });

  it('withLock runs the function and releases afterwards, even on error', async () => {
    await expect(locks.withLock('k', 1000, async () => 42)).resolves.toBe(42);
    await expect(
      locks.withLock('k', 1000, async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await locks.acquire('k', 1000)).not.toBeNull();
  });

  it('withLock throws LockNotAcquiredError when busy', async () => {
    await locks.acquire('k', 1000);
    await expect(locks.withLock('k', 1000, async () => 1)).rejects.toBeInstanceOf(
      LockNotAcquiredError,
    );
  });
});
