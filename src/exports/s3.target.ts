import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { Injectable } from '@nestjs/common';
import { AppConfig } from '../config/app-config.service';
import type { DateRange } from '../platforms/ad-platform.interface';
import type { CampaignReportRow } from '../reports/reports.service';
import { toCsv } from './csv';
import { ExportOutcome, ExportTarget, REPORT_COLUMNS } from './export-target.interface';

/** CSV archive in S3. Deterministic key => re-running overwrites the same object. */
@Injectable()
export class S3Target implements ExportTarget {
  readonly name = 's3' as const;
  private client?: S3Client;

  constructor(private readonly config: AppConfig) {}

  isConfigured(): boolean {
    return Boolean(this.config.get('S3_REPORTS_BUCKET'));
  }

  async write(rows: CampaignReportRow[], range: DateRange): Promise<ExportOutcome> {
    this.client ??= new S3Client({ region: this.config.get('AWS_REGION') });
    const bucket = this.config.get('S3_REPORTS_BUCKET')!;
    const key = `reports/campaigns/${range.from}_${range.to}.csv`;
    await this.client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: toCsv(rows, REPORT_COLUMNS),
        ContentType: 'text/csv',
      }),
    );
    return { rowsWritten: rows.length, location: `s3://${bucket}/${key}`, failedBatches: [] };
  }
}
