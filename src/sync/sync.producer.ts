import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { lookbackRange } from '../common/dates';
import { JOBS, QUEUES } from '../common/queues';
import { AppConfig } from '../config/app-config.service';
import type { DateRange } from '../platforms/ad-platform.interface';
import { syncIdempotencyKey } from './sync.service';

export interface SyncAccountJob {
  accountId: string;
  range: DateRange;
  idempotencyKey: string;
}

@Injectable()
export class SyncProducer {
  constructor(
    @InjectQueue(QUEUES.SYNC) private readonly queue: Queue,
    private readonly config: AppConfig,
  ) {}

  /**
   * jobId = idempotency key, so BullMQ itself drops duplicate enqueues
   * while a job with the same key is waiting/active/retained.
   */
  async enqueueAccount(
    accountId: string,
    range?: DateRange,
    clientKey?: string,
  ): Promise<{ jobId: string; idempotencyKey: string }> {
    const window = range ?? lookbackRange(this.config.get('SYNC_LOOKBACK_DAYS'));
    const idempotencyKey = syncIdempotencyKey(accountId, window, clientKey ?? 'manual');
    const job = await this.queue.add(
      JOBS.SYNC_ACCOUNT,
      { accountId, range: window, idempotencyKey } satisfies SyncAccountJob,
      { jobId: idempotencyKey.replace(/:/g, '_') },
    );
    return { jobId: job.id!, idempotencyKey };
  }
}
