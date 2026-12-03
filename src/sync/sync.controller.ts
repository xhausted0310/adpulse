import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { DB } from '../database/database.constants';
import type { Database } from '../database/database.module';
import { syncRuns } from '../database/schema';
import { SyncProducer } from './sync.producer';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const triggerSchema = z
  .object({ from: isoDate, to: isoDate })
  .refine((r) => r.from <= r.to, 'from must be <= to')
  .optional();

@Controller('accounts/:id/sync')
export class SyncController {
  constructor(
    private readonly producer: SyncProducer,
    @Inject(DB) private readonly db: Database,
  ) {}

  /** Send `Idempotency-Key` to make client retries safe. */
  @Post()
  @HttpCode(202)
  trigger(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(triggerSchema)) range: z.infer<typeof triggerSchema>,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.producer.enqueueAccount(id, range, idempotencyKey);
  }

  @Get('runs')
  runs(@Param('id', ParseUUIDPipe) id: string) {
    return this.db
      .select()
      .from(syncRuns)
      .where(eq(syncRuns.accountId, id))
      .orderBy(desc(syncRuns.startedAt))
      .limit(50);
  }
}
