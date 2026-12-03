import { TransientError } from '../common/errors/errors';
import { MetricsService } from '../common/metrics/metrics.service';
import { RedisLockService } from '../common/redis/redis-lock.service';
import type { AppConfig } from '../config/app-config.service';
import type { AdAccount, SyncRun } from '../database/schema';
import type { AdPlatformClient } from '../platforms/ad-platform.interface';
import { MockAdPlatformClient } from '../platforms/mock/mock.client';
import type { PlatformRegistry } from '../platforms/platform.registry';
import { FakeRedis } from '../test-utils/fake-redis';
import type { MetricRow, RunPatch, SyncRepository } from './sync.repository';
import { SyncIncompleteError, SyncService } from './sync.service';

const account: AdAccount = {
  id: 'acc-1',
  platform: 'mock',
  externalId: 'ext-1',
  name: 'Test',
  currency: 'USD',
  isActive: true,
  lastSyncedAt: null,
  createdAt: new Date(),
};
const range = { from: '2026-01-01', to: '2026-01-03' };

/** In-memory repository mirroring the upsert semantics of the SQL one. */
class FakeRepo {
  campaigns = new Map<string, string>();
  metrics = new Map<string, MetricRow>();
  runs = new Map<string, SyncRun>();
  finished: RunPatch[] = [];

  async findAccount(id: string) {
    return id === account.id ? account : undefined;
  }
  async startRun(accountId: string, key: string) {
    const existing = this.runs.get(key);
    if (existing?.status === 'succeeded') return { run: existing, alreadyDone: true };
    const run = {
      id: `run-${key}`,
      accountId,
      idempotencyKey: key,
      status: 'running',
      pagesFetched: 0,
      rowsUpserted: 0,
      errors: [],
    } as unknown as SyncRun;
    this.runs.set(key, run);
    return { run, alreadyDone: false };
  }
  async campaignIdMap() {
    return new Map(this.campaigns);
  }
  async upsertCampaigns(_a: string, items: { externalId: string }[]) {
    for (const c of items)
      if (!this.campaigns.has(c.externalId)) this.campaigns.set(c.externalId, `id-${c.externalId}`);
    return new Map(items.map((c) => [c.externalId, this.campaigns.get(c.externalId)!]));
  }
  async upsertMetrics(rows: MetricRow[]) {
    for (const r of rows) this.metrics.set(`${r.campaignId}:${r.date}`, r);
    return rows.length;
  }
  async finishRun(runId: string, _accountId: string, patch: RunPatch) {
    this.finished.push(patch);
    for (const run of this.runs.values()) if (run.id === runId) Object.assign(run, patch);
  }
}

function setup(client: AdPlatformClient) {
  const repo = new FakeRepo();
  const locks = new RedisLockService(new FakeRedis().asRedis());
  const registry = { get: () => client } as unknown as PlatformRegistry;
  const config = { get: () => 60_000 } as unknown as AppConfig;
  const service = new SyncService(
    repo as unknown as SyncRepository,
    registry,
    locks,
    config,
    new MetricsService(),
  );
  return { repo, service, locks };
}

describe('SyncService', () => {
  it('syncs all campaigns and metric pages', async () => {
    const client = new MockAdPlatformClient('mock', { campaignsPerAccount: 4, pageSize: 5 });
    const { repo, service } = setup(client);

    const result = await service.syncAccount('acc-1', range, 'key-1');

    expect(result.status).toBe('succeeded');
    expect(result.rowsUpserted).toBe(12); // 4 campaigns x 3 days
    expect(repo.metrics.size).toBe(12);
    expect(result.errors).toEqual([]);
  });

  it('is idempotent: re-running a succeeded key is skipped', async () => {
    const { service } = setup(new MockAdPlatformClient('mock', { campaignsPerAccount: 2 }));
    await service.syncAccount('acc-1', range, 'key-1');
    const second = await service.syncAccount('acc-1', range, 'key-1');
    expect(second.skipped).toBe('already_succeeded');
  });

  it('re-syncing the same window does not duplicate metric rows', async () => {
    const { repo, service } = setup(new MockAdPlatformClient('mock', { campaignsPerAccount: 2 }));
    await service.syncAccount('acc-1', range, 'key-1');
    await service.syncAccount('acc-1', range, 'key-2');
    expect(repo.metrics.size).toBe(6);
  });

  it('keeps already-fetched pages on a mid-pagination failure and asks for a retry', async () => {
    const client = new MockAdPlatformClient('mock', { campaignsPerAccount: 4, pageSize: 5 });
    const original = client.getDailyMetrics.bind(client);
    jest.spyOn(client, 'getDailyMetrics').mockImplementation(async (acc, r, cursor) => {
      if (cursor === '5') throw new TransientError('503 on page 2', 'mock', 503);
      return original(acc, r, cursor);
    });
    const { repo, service } = setup(client);

    const err = await service.syncAccount('acc-1', range, 'key-1').catch((e: unknown) => e);

    expect(err).toBeInstanceOf(SyncIncompleteError);
    const { result } = err as SyncIncompleteError;
    expect(result.status).toBe('partial');
    expect(result.rowsUpserted).toBe(5);
    expect(result.errors).toEqual([expect.objectContaining({ scope: 'metrics', retryable: true })]);
    expect(repo.finished[0].status).toBe('partial');
  });

  it('skips rows for unknown campaigns and reports them without forcing a retry', async () => {
    const client: AdPlatformClient = {
      platform: 'mock',
      listCampaigns: async () => ({ items: [{ externalId: 'c1', name: 'C1', status: 'ACTIVE' }] }),
      getDailyMetrics: async () => ({
        items: [
          {
            campaignExternalId: 'c1',
            date: '2026-01-01',
            impressions: 1,
            clicks: 1,
            spend: 1,
            conversions: 0,
            installs: 0,
          },
          {
            campaignExternalId: 'ghost',
            date: '2026-01-01',
            impressions: 1,
            clicks: 1,
            spend: 1,
            conversions: 0,
            installs: 0,
          },
        ],
      }),
    };
    const { service } = setup(client);
    const result = await service.syncAccount('acc-1', range, 'k');
    expect(result.status).toBe('partial');
    expect(result.rowsUpserted).toBe(1);
    expect(result.errors[0]).toMatchObject({
      retryable: false,
      message: expect.stringContaining('ghost'),
    });
  });

  it('refuses to run while another worker holds the account lock', async () => {
    const { service, locks } = setup(new MockAdPlatformClient('mock'));
    await locks.acquire('sync:acc-1', 60_000);
    await expect(service.syncAccount('acc-1', range, 'k')).rejects.toThrow(
      /held by another worker/,
    );
  });
});
