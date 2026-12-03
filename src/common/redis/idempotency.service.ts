import { Inject, Injectable } from '@nestjs/common';
import type Redis from 'ioredis';
import { REDIS } from './redis.constants';

type Entry<T> = { state: 'in_progress' } | { state: 'done'; result: T };

export class IdempotencyConflictError extends Error {
  constructor(readonly key: string) {
    super(`Operation ${key} is already in progress`);
    this.name = 'IdempotencyConflictError';
  }
}

/**
 * Idempotency keys stored in Redis.
 *  - First caller marks the key "in_progress" (SET NX) and runs the operation.
 *  - The result is cached for `ttlSec`; repeated calls return the cached result.
 *  - Concurrent duplicates get IdempotencyConflictError.
 *  - On failure the key is removed so the operation can be retried.
 */
@Injectable()
export class IdempotencyService {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async run<T>(
    key: string,
    ttlSec: number,
    fn: () => Promise<T>,
  ): Promise<{ result: T; replayed: boolean }> {
    const redisKey = `idem:${key}`;
    const claimed = await this.redis.set(
      redisKey,
      JSON.stringify({ state: 'in_progress' }),
      'EX',
      ttlSec,
      'NX',
    );

    if (claimed !== 'OK') {
      const raw = await this.redis.get(redisKey);
      const entry = raw ? (JSON.parse(raw) as Entry<T>) : null;
      if (entry?.state === 'done') return { result: entry.result, replayed: true };
      throw new IdempotencyConflictError(key);
    }

    try {
      const result = await fn();
      await this.redis.set(redisKey, JSON.stringify({ state: 'done', result }), 'EX', ttlSec);
      return { result, replayed: false };
    } catch (err) {
      await this.redis.del(redisKey);
      throw err;
    }
  }
}
