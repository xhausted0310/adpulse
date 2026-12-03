import { InjectQueue } from '@nestjs/bullmq';
import { Body, Controller, Get, Headers, HttpCode, Post } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { z } from 'zod';
import { JOBS, QUEUES } from '../common/queues';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import type { ExportJob } from './exports.processor';
import { ExportsService } from './exports.service';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const bodySchema = z.object({
  target: z.enum(['google_sheets', 'airtable', 's3']),
  from: isoDate,
  to: isoDate,
});

@Controller('exports')
export class ExportsController {
  constructor(
    @InjectQueue(QUEUES.EXPORT) private readonly queue: Queue,
    private readonly exportsService: ExportsService,
  ) {}

  @Get('targets')
  targets() {
    return { configured: this.exportsService.configuredTargets() };
  }

  @Post()
  @HttpCode(202)
  async enqueue(
    @Body(new ZodValidationPipe(bodySchema)) body: z.infer<typeof bodySchema>,
    @Headers('idempotency-key') clientKey?: string,
  ) {
    const idempotencyKey = `export:${body.target}:${body.from}:${body.to}:${clientKey ?? 'manual'}`;
    const job = await this.queue.add(
      JOBS.EXPORT_REPORT,
      {
        target: body.target,
        range: { from: body.from, to: body.to },
        idempotencyKey,
      } satisfies ExportJob,
      { jobId: idempotencyKey.replace(/:/g, '_') },
    );
    return { jobId: job.id, idempotencyKey };
  }
}
