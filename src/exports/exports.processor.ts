import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job, UnrecoverableError } from 'bullmq';
import { MetricsService } from '../common/metrics/metrics.service';
import { JOBS, QUEUES } from '../common/queues';
import type { DateRange } from '../platforms/ad-platform.interface';
import { ExportsService, ExportTargetName } from './exports.service';

export interface ExportJob {
  target: ExportTargetName;
  range: DateRange;
  idempotencyKey: string;
}

@Processor(QUEUES.EXPORT, { concurrency: 2 })
export class ExportsProcessor extends WorkerHost {
  constructor(
    private readonly exportsService: ExportsService,
    private readonly metrics: MetricsService,
  ) {
    super();
  }

  async process(job: Job<ExportJob>) {
    if (job.name !== JOBS.EXPORT_REPORT) throw new UnrecoverableError(`Unknown job ${job.name}`);
    try {
      const res = await this.exportsService.run(
        job.data.target,
        job.data.range,
        job.data.idempotencyKey,
      );
      this.metrics.jobs.inc({ queue: QUEUES.EXPORT, outcome: 'completed' });
      return res;
    } catch (err) {
      this.metrics.jobs.inc({ queue: QUEUES.EXPORT, outcome: 'failed' });
      throw err;
    }
  }
}
