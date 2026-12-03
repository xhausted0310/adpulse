import { InjectQueue } from '@nestjs/bullmq';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import type { Queue } from 'bullmq';
import { z } from 'zod';
import { JOBS, QUEUES } from '../common/queues';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import type { InsightJob } from './insights.processor';
import { INSIGHT_PROMPT, InsightsService } from './insights.service';
import { PromptRegistry } from './prompts/prompt-registry.service';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const bodySchema = z.object({
  from: isoDate,
  to: isoDate,
  promptVersion: z.number().int().positive().optional(),
});

@Controller()
export class InsightsController {
  constructor(
    @InjectQueue(QUEUES.INSIGHTS) private readonly queue: Queue,
    private readonly insightsService: InsightsService,
    private readonly prompts: PromptRegistry,
  ) {}

  @Post('accounts/:id/insights')
  @HttpCode(202)
  async enqueue(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(bodySchema)) body: z.infer<typeof bodySchema>,
  ) {
    const version = body.promptVersion ?? 'active';
    const job = await this.queue.add(
      JOBS.GENERATE_INSIGHT,
      {
        accountId: id,
        range: { from: body.from, to: body.to },
        promptVersion: body.promptVersion,
      } satisfies InsightJob,
      { jobId: `insight_${id}_${body.from}_${body.to}_v${version}` },
    );
    return { jobId: job.id };
  }

  @Get('accounts/:id/insights')
  list(@Param('id', ParseUUIDPipe) id: string) {
    return this.insightsService.list(id);
  }

  @Get('prompts')
  prompts_() {
    return this.prompts.list(INSIGHT_PROMPT);
  }

  @Post('prompts/:version/activate')
  @HttpCode(204)
  activate(@Param('version', ParseIntPipe) version: number) {
    return this.prompts.activate(INSIGHT_PROMPT, version);
  }
}
