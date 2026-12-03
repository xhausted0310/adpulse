import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module';
import { PlatformsModule } from '../platforms/platforms.module';
import { SyncProducer } from './sync.producer';
import { SyncRepository } from './sync.repository';
import { SyncService } from './sync.service';

@Module({
  imports: [PlatformsModule, AccountsModule],
  providers: [SyncRepository, SyncService, SyncProducer],
  exports: [SyncService, SyncProducer],
})
export class SyncModule {}
