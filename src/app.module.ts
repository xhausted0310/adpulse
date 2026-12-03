import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { AccountsController } from './accounts/accounts.controller';
import { AccountsModule } from './accounts/accounts.module';
import { HttpMetricsInterceptor } from './common/metrics/http-metrics.interceptor';
import { MetricsController } from './common/metrics/metrics.controller';
import { CoreModule } from './core.module';
import { ExportsController } from './exports/exports.controller';
import { ExportsModule } from './exports/exports.module';
import { HealthController } from './health/health.controller';
import { InsightsController } from './insights/insights.controller';
import { InsightsModule } from './insights/insights.module';
import { ReportsController } from './reports/reports.controller';
import { ReportsModule } from './reports/reports.module';
import { SyncController } from './sync/sync.controller';
import { SyncModule } from './sync/sync.module';

/** HTTP API process: accepts requests and enqueues work; never runs jobs itself. */
@Module({
  imports: [CoreModule, AccountsModule, SyncModule, ReportsModule, ExportsModule, InsightsModule],
  controllers: [
    HealthController,
    MetricsController,
    AccountsController,
    SyncController,
    ReportsController,
    ExportsController,
    InsightsController,
  ],
  providers: [{ provide: APP_INTERCEPTOR, useClass: HttpMetricsInterceptor }],
})
export class AppModule {}
