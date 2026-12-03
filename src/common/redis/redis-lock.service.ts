import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type Redis from 'ioredis';
import { REDIS } from './redis.constants';

/** Only delete / extend the lock if we still own it (compare token atomically). */
const RELEASE_SCRIPT = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
else
  return 0
end`;

const EXTEND_SCRIPT = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("pexpire", KEYS[1], ARGV[2])
else
  return 0
end`;

export interface Lock {
  key: string;
  token: string;
}

export class LockNotAcquiredError extends Error {
  constructor(readonly key: string) {
    super(`Lock ${key} is held by another worker`);
    this.name = 'LockNotAcquiredError';
  }
}

/**
 * Single-instance Redis lock (SET NX PX + token-checked release).
 * Sufficient for a single Redis primary; Redlock would be needed across independent masters.
 */
@Injectable()
export class RedisLockService {
  private readonly logger = new Logger(RedisLockService.name);

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async acquire(key: string, ttlMs: number): Promise<Lock | null> {
    const token = randomUUID();
    const res = await this.redis.set(`lock:${key}`, token, 'PX', ttlMs, 'NX');
    return res === 'OK' ? { key: `lock:${key}`, token } : null;
  }

  async release(lock: Lock): Promise<boolean> {
    const res = (await this.redis.eval(RELEASE_SCRIPT, 1, lock.key, lock.token)) as number;
    return res === 1;
  }

  async extend(lock: Lock, ttlMs: number): Promise<boolean> {
    const res = (await this.redis.eval(EXTEND_SCRIPT, 1, lock.key, lock.token, ttlMs)) as number;
    return res === 1;
  }

  /**
   * Runs `fn` while holding the lock. The lock is auto-extended at ttl/3 intervals
   * so long syncs do not lose it, and always released (if still owned) afterwards.
   */
  async withLock<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
    const lock = await this.acquire(key, ttlMs);
    if (!lock) throw new LockNotAcquiredError(key);

    const heartbeat = setInterval(
      () => {
        this.extend(lock, ttlMs).then(
          (ok) => !ok && this.logger.warn({ key }, 'lock lost during heartbeat'),
          (err: unknown) => this.logger.error({ key, err }, 'lock heartbeat failed'),
        );
      },
      Math.max(1_000, Math.floor(ttlMs / 3)),
    );
    heartbeat.unref();

    try {
      return await fn();
    } finally {
      clearInterval(heartbeat);
      await this.release(lock).catch((err: unknown) =>
        this.logger.error({ key, err }, 'lock release failed'),
      );
    }
  }
}
