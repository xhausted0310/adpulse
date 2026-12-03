import { Injectable, Logger } from '@nestjs/common';
import { isRetryable } from '../common/errors/errors';
import { MetricsService } from '../common/metrics/metrics.service';
import { RedisLockService } from '../common/redis/redis-lock.service';
import { AppConfig } from '../config/app-config.service';
import type { SyncErrorEntry, SyncRun } from '../database/schema';
import type { DateRange } from '../platforms/ad-platform.interface';
import { paginate } from '../platforms/paginate';
import { PlatformRegistry } from '../platforms/platform.registry';
import { MetricRow, SyncRepository } from './sync.repository';

export interface SyncResult {
  runId: string;
  status: SyncRun['status'];
  pagesFetched: number;
  rowsUpserted: number;
  errors: SyncErrorEntry[];
  skipped?: 'already_succeeded';
}

/** Thrown so BullMQ retries the job; safe because every write is an upsert. */
export class SyncIncompleteError extends Error {
  constructor(readonly result: SyncResult) {
    super(`Sync ${result.runId} incomplete: ${result.errors.map((e) => e.message).join('; ')}`);
    this.name = 'SyncIncompleteError';
  }
}

export const syncIdempotencyKey = (accountId: string, range: DateRange, suffix = 'scheduled') =>
  `sync:${accountId}:${range.from}:${range.to}:${suffix}`;

@Injectable()
export class SyncService {
  private readonly logger = new Logger(SyncService.name);

  constructor(
    private readonly repo: SyncRepository,
    private readonly platforms: PlatformRegistry,
    private readonly locks: RedisLockService,
    private readonly config: AppConfig,
    private readonly metrics: MetricsService,
  ) {}

  /**
   * Syncs one ad account for a date window.
   *  - distributed lock per account (no two workers sync the same account)
   *  - idempotency key per (account, window) recorded in sync_runs
   *  - partial failures are recorded per page; whatever was fetched is kept
   */
  async syncAccount(
    accountId: string,
    range: DateRange,
    idempotencyKey: string,
  ): Promise<SyncResult> {
    const account = await this.repo.findAccount(accountId);
    if (!account) throw new Error(`Account ${accountId} not found`);

    return this.locks.withLock(
      `sync:${accountId}`,
      this.config.get('SYNC_LOCK_TTL_MS'),
      async () => {
        const { run, alreadyDone } = await this.repo.startRun(accountId, idempotencyKey, range);
        if (alreadyDone) {
          this.logger.log(
            { accountId, runId: run.id },
            'sync already succeeded for this key, skipping',
          );
          return {
            runId: run.id,
            status: run.status,
            pagesFetched: run.pagesFetched,
            rowsUpserted: run.rowsUpserted,
            errors: run.errors,
            skipped: 'already_succeeded',
          };
        }

        const client = this.platforms.get(account.platform);
        const errors: SyncErrorEntry[] = [];
        let pagesFetched = 0;
        let rowsUpserted = 0;

        // 1. Campaigns. A failure here still lets us sync metrics for campaigns we already know.
        const campaignIds = await this.repo.campaignIdMap(accountId);
        try {
          for await (const page of paginate((cursor) =>
            client.listCampaigns(account.externalId, cursor),
          )) {
            pagesFetched++;
            for (const [ext, id] of await this.repo.upsertCampaigns(accountId, page.items))
              campaignIds.set(ext, id);
          }
        } catch (err) {
          errors.push(toErrorEntry('campaigns', err));
        }

        // 2. Daily metrics, persisted page-by-page so a mid-stream failure keeps earlier pages.
        try {
          for await (const page of paginate((cursor) =>
            client.getDailyMetrics(account.externalId, range, cursor),
          )) {
            pagesFetched++;
            const rows: MetricRow[] = [];
            // Rows for campaigns we could not resolve are skipped; retrying would not fix them.
            const unknown = new Set<string>();
            for (const { campaignExternalId, ...m } of page.items) {
              const campaignId = campaignIds.get(campaignExternalId);
              if (campaignId) rows.push({ campaignId, ...m });
              else unknown.add(campaignExternalId);
            }
            if (unknown.size > 0) {
              errors.push({
                scope: `metrics:page${page.pageIndex}`,
                message: `unknown campaigns: ${[...unknown].join(',')}`,
                retryable: false,
              });
            }
            rowsUpserted += await this.repo.upsertMetrics(rows);
          }
        } catch (err) {
          errors.push(toErrorEntry('metrics', err));
        }

        this.metrics.rowsSynced.inc({ platform: account.platform }, rowsUpserted);
        const status: SyncRun['status'] =
          errors.length === 0 ? 'succeeded' : rowsUpserted > 0 ? 'partial' : 'failed';
        await this.repo.finishRun(run.id, accountId, {
          status,
          pagesFetched,
          rowsUpserted,
          errors,
        });

        const result: SyncResult = { runId: run.id, status, pagesFetched, rowsUpserted, errors };
        this.logger.log({ accountId, platform: account.platform, ...result }, 'sync finished');
        if (errors.some((e) => e.retryable)) throw new SyncIncompleteError(result);
        return result;
      },
    );
  }
}

function toErrorEntry(scope: string, err: unknown): SyncErrorEntry {
  return {
    scope,
    message: err instanceof Error ? err.message : String(err),
    retryable: isRetryable(err),
  };
}
