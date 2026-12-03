import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { JOBS, QUEUES } from '../common/queues';
import { AppConfig } from '../config/app-config.service';

/** Registers the repeatable "sync all accounts" job. Upsert = safe on every worker boot. */
@Injectable()
export class SyncScheduler implements OnApplicationBootstrap {
  private readonly logger = new Logger(SyncScheduler.name);

  constructor(
    @InjectQueue(QUEUES.SYNC) private readonly queue: Queue,
    private readonly config: AppConfig,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const pattern = this.config.get('SYNC_CRON');
    await this.queue.upsertJobScheduler('sync-all-accounts', { pattern }, { name: JOBS.SYNC_ALL });
    this.logger.log({ pattern }, 'sync scheduler registered');
  }
}
