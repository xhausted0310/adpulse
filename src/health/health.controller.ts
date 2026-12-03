import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import type Redis from 'ioredis';
import type { Pool } from 'pg';
import { REDIS } from '../common/redis/redis.constants';
import { PG_POOL } from '../database/database.constants';

@Controller('health')
export class HealthController {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  @Get()
  async check() {
    const checks = await Promise.allSettled([this.pool.query('SELECT 1'), this.redis.ping()]);
    const result = {
      postgres: checks[0].status === 'fulfilled',
      redis: checks[1].status === 'fulfilled',
    };
    if (!result.postgres || !result.redis) throw new ServiceUnavailableException(result);
    return { status: 'ok', ...result };
  }
}
