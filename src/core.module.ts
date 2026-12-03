import { Module } from '@nestjs/common';
import { LoggingModule } from './common/logging/logging.module';
import { MetricsModule } from './common/metrics/metrics.module';
import { QueuesModule } from './common/queues.module';
import { RedisModule } from './common/redis/redis.module';
import { AppConfigModule } from './config/config.module';
import { DatabaseModule } from './database/database.module';

/** Infrastructure shared by the API and worker processes. */
@Module({
  imports: [
    AppConfigModule,
    LoggingModule,
    MetricsModule,
    DatabaseModule,
    RedisModule,
    QueuesModule,
  ],
})
export class CoreModule {}
