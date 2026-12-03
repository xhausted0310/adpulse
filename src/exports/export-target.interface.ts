import type { DateRange } from '../platforms/ad-platform.interface';
import type { CampaignReportRow } from '../reports/reports.service';

export interface ExportOutcome {
  rowsWritten: number;
  location: string;
  /** Batches that failed after retries (partial failure). */
  failedBatches: { index: number; error: string }[];
}

export interface ExportTarget {
  readonly name: 'google_sheets' | 'airtable' | 's3';
  isConfigured(): boolean;
  write(rows: CampaignReportRow[], range: DateRange): Promise<ExportOutcome>;
}

export const EXPORT_TARGETS = Symbol('EXPORT_TARGETS');

export const REPORT_COLUMNS = [
  'platform',
  'campaignExternalId',
  'campaignName',
  'status',
  'impressions',
  'clicks',
  'spend',
  'conversions',
  'installs',
  'ctr',
  'cpc',
  'cpa',
  'cpi',
] as const satisfies readonly (keyof CampaignReportRow)[];
