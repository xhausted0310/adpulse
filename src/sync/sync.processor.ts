import { InjectQueue, OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job, Queue, UnrecoverableError } from 'bullmq';
import { AccountsService } from '../accounts/accounts.service';
import { lookbackRange, toIsoDate } from '../common/dates';
import { DeadLetterPayload, JOBS, QUEUES } from '../common/queues';
import { MetricsService } from '../common/metrics/metrics.service';
import { LockNotAcquiredError } from '../common/redis/redis-lock.service';
import { AppConfig } from '../config/app-config.service';
import type { SyncAccountJob } from './sync.producer';
import { SyncService, syncIdempotencyKey } from './sync.service';

@Processor(QUEUES.SYNC, { concurrency: 4 })
export class SyncProcessor extends WorkerHost {
  private readonly logger = new Logger(SyncProcessor.name);

  constructor(
    private readonly sync: SyncService,
    private readonly accounts: AccountsService,
    private readonly config: AppConfig,
    private readonly metrics: MetricsService,
    @InjectQueue(QUEUES.SYNC) private readonly syncQueue: Queue,
    @InjectQueue(QUEUES.DEAD_LETTER) private readonly dlq: Queue,
  ) {
    super();
  }

  async process(job: Job): Promise<unknown> {
    const end = this.metrics.jobDuration.startTimer({ queue: QUEUES.SYNC });
    try {
      switch (job.name) {
        case JOBS.SYNC_ALL:
          return await this.fanOut();
        case JOBS.SYNC_ACCOUNT:
          return await this.syncOne(job as Job<SyncAccountJob>);
        default:
          throw new UnrecoverableError(`Unknown job ${job.name}`);
      }
    } finally {
      end();
    }
  }

  /** Scheduler tick: enqueue one job per active account. jobId dedupes overlapping ticks. */
  private async fanOut(): Promise<{ enqueued: number }> {
    const range = lookbackRange(this.config.get('SYNC_LOOKBACK_DAYS'));
    const tick = toIsoDate(new Date()) + 'T' + new Date().getUTCHours();
    const accounts = await this.accounts.listActive();
    await this.syncQueue.addBulk(
      accounts.map((a) => {
        const idempotencyKey = syncIdempotencyKey(a.id, range, `scheduled-${tick}`);
        return {
          name: JOBS.SYNC_ACCOUNT,
          data: { accountId: a.id, range, idempotencyKey } satisfies SyncAccountJob,
          opts: { jobId: idempotencyKey.replace(/:/g, '_') },
        };
      }),
    );
    return { enqueued: accounts.length };
  }

  private async syncOne(job: Job<SyncAccountJob>) {
    const { accountId, range, idempotencyKey } = job.data;
    try {
      return await this.sync.syncAccount(accountId, range, idempotencyKey);
    } catch (err) {
      if (err instanceof LockNotAcquiredError) {
        // Another worker is syncing this account right now; let backoff retry later.
        this.logger.warn({ accountId }, 'account locked, will retry');
      }
      throw err;
    }
  }

  @OnWorkerEvent('completed')
  onCompleted(job: Job): void {
    this.metrics.jobs.inc({ queue: QUEUES.SYNC, outcome: 'completed' });
    this.logger.debug({ jobId: job.id, name: job.name }, 'job completed');
  }

  /** After the last attempt the job is copied to the dead-letter queue for inspection / replay. */
  @OnWorkerEvent('failed')
  async onFailed(job: Job | undefined, err: Error): Promise<void> {
    if (!job) return;
    const exhausted =
      job.attemptsMade >= (job.opts.attempts ?? 1) || err instanceof UnrecoverableError;
    this.metrics.jobs.inc({
      queue: QUEUES.SYNC,
      outcome: exhausted ? 'dead_lettered' : 'retrying',
    });
    this.logger.warn(
      { jobId: job.id, attempt: job.attemptsMade, err: err.message },
      exhausted ? 'job dead-lettered' : 'job failed, retrying',
    );
    if (exhausted) {
      await this.dlq.add('dead', {
        queue: QUEUES.SYNC,
        jobName: job.name,
        jobId: job.id,
        data: job.data,
        failedReason: err.message,
        attemptsMade: job.attemptsMade,
      } satisfies DeadLetterPayload);
    }
  }
}
