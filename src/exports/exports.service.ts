import { Inject, Injectable, Logger } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { DB } from '../database/database.constants';
import type { Database } from '../database/database.module';
import { exportRuns } from '../database/schema';
import type { DateRange } from '../platforms/ad-platform.interface';
import { ReportsService } from '../reports/reports.service';
import { EXPORT_TARGETS, ExportTarget } from './export-target.interface';

export type ExportTargetName = ExportTarget['name'];

export class ExportIncompleteError extends Error {}

@Injectable()
export class ExportsService {
  private readonly logger = new Logger(ExportsService.name);
  private readonly targets: Map<ExportTargetName, ExportTarget>;

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(EXPORT_TARGETS) targets: ExportTarget[],
    private readonly reports: ReportsService,
  ) {
    this.targets = new Map(targets.map((t) => [t.name, t]));
  }

  configuredTargets(): ExportTargetName[] {
    return [...this.targets.values()].filter((t) => t.isConfigured()).map((t) => t.name);
  }

  async run(targetName: ExportTargetName, range: DateRange, idempotencyKey: string) {
    const target = this.targets.get(targetName);
    if (!target?.isConfigured()) throw new Error(`Export target ${targetName} is not configured`);

    const [claimed] = await this.db
      .insert(exportRuns)
      .values({ target: targetName, idempotencyKey })
      .onConflictDoNothing({ target: exportRuns.idempotencyKey })
      .returning();
    const [run] = claimed
      ? [claimed]
      : await this.db
          .select()
          .from(exportRuns)
          .where(eq(exportRuns.idempotencyKey, idempotencyKey));
    if (run.status === 'succeeded') return { runId: run.id, skipped: true, location: run.location };

    const rows = await this.reports.campaignReport(range);
    const outcome = await target.write(rows, range);
    const status =
      outcome.failedBatches.length === 0
        ? 'succeeded'
        : outcome.rowsWritten > 0
          ? 'partial'
          : 'failed';

    await this.db
      .update(exportRuns)
      .set({
        status,
        rows: outcome.rowsWritten,
        location: outcome.location,
        error: outcome.failedBatches.length ? JSON.stringify(outcome.failedBatches) : null,
      })
      .where(eq(exportRuns.id, run.id));

    this.logger.log({ target: targetName, status, rows: outcome.rowsWritten }, 'export finished');
    // Upserts make it safe to retry the whole export to fill in failed batches.
    if (status !== 'succeeded')
      throw new ExportIncompleteError(
        `${targetName}: ${outcome.failedBatches.length} batch(es) failed`,
      );
    return { runId: run.id, skipped: false, location: outcome.location };
  }
}
