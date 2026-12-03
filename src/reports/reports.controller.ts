import { Controller, Get, Query } from '@nestjs/common';
import { z } from 'zod';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { ReportsService } from './reports.service';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const querySchema = z.object({
  from: isoDate,
  to: isoDate,
  accountId: z.string().uuid().optional(),
});

@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('campaigns')
  campaigns(@Query(new ZodValidationPipe(querySchema)) q: z.infer<typeof querySchema>) {
    return this.reports.campaignReport({ from: q.from, to: q.to }, q.accountId);
  }
}
