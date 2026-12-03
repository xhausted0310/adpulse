import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job, UnrecoverableError } from 'bullmq';
import { PermanentError } from '../common/errors/errors';
import { MetricsService } from '../common/metrics/metrics.service';
import { JOBS, QUEUES } from '../common/queues';
import type { DateRange } from '../platforms/ad-platform.interface';
import { InsightsService } from './insights.service';

export interface InsightJob {
  accountId: string;
  range: DateRange;
  promptVersion?: number;
}

@Processor(QUEUES.INSIGHTS, { concurrency: 2 })
export class InsightsProcessor extends WorkerHost {
  constructor(
    private readonly insightsService: InsightsService,
    private readonly metrics: MetricsService,
  ) {
    super();
  }

  async process(job: Job<InsightJob>) {
    if (job.name !== JOBS.GENERATE_INSIGHT) throw new UnrecoverableError(`Unknown job ${job.name}`);
    try {
      const row = await this.insightsService.generate(
        job.data.accountId,
        job.data.range,
        job.data.promptVersion,
      );
      this.metrics.jobs.inc({ queue: QUEUES.INSIGHTS, outcome: 'completed' });
      return { insightId: row.id };
    } catch (err) {
      this.metrics.jobs.inc({ queue: QUEUES.INSIGHTS, outcome: 'failed' });
      // A refusal or a 400 will not get better on retry.
      if (err instanceof PermanentError) throw new UnrecoverableError(err.message);
      throw err;
    }
  }
}
