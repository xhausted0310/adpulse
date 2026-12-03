import { Module } from '@nestjs/common';
import { AccountsModule } from './accounts/accounts.module';
import { MetricsController } from './common/metrics/metrics.controller';
import { CoreModule } from './core.module';
import { ExportsModule } from './exports/exports.module';
import { ExportsProcessor } from './exports/exports.processor';
import { HealthController } from './health/health.controller';
import { InsightsModule } from './insights/insights.module';
import { InsightsProcessor } from './insights/insights.processor';
import { SyncModule } from './sync/sync.module';
import { SyncProcessor } from './sync/sync.processor';
import { SyncScheduler } from './sync/sync.scheduler';

/** Worker process: BullMQ consumers + scheduler. Exposes only /health and /metrics. */
@Module({
  imports: [CoreModule, AccountsModule, SyncModule, ExportsModule, InsightsModule],
  controllers: [HealthController, MetricsController],
  providers: [SyncProcessor, SyncScheduler, ExportsProcessor, InsightsProcessor],
})
export class WorkerModule {}
