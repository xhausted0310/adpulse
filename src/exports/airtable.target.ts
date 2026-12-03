import { Injectable } from '@nestjs/common';
import { HttpClient } from '../common/http/http-client';
import { TokenBucket } from '../common/http/token-bucket';
import { MetricsService } from '../common/metrics/metrics.service';
import { AppConfig } from '../config/app-config.service';
import type { DateRange } from '../platforms/ad-platform.interface';
import type { CampaignReportRow } from '../reports/reports.service';
import { chunk } from './csv';
import { ExportOutcome, ExportTarget } from './export-target.interface';

/** Airtable limits: 10 records per request, 5 requests/second per base. */
const AIRTABLE_BATCH = 10;

@Injectable()
export class AirtableTarget implements ExportTarget {
  readonly name = 'airtable' as const;
  private readonly http: HttpClient;

  constructor(
    private readonly config: AppConfig,
    metrics: MetricsService,
  ) {
    this.http = new HttpClient({
      provider: 'airtable',
      limiter: new TokenBucket(5, 5),
      onRequest: metrics.recordExternalCall,
    });
  }

  isConfigured(): boolean {
    return Boolean(this.config.get('AIRTABLE_API_KEY') && this.config.get('AIRTABLE_BASE_ID'));
  }

  /**
   * Uses `performUpsert` keyed on a deterministic "Key" field, so retries never
   * create duplicates. Each batch is independent: a failing batch is reported
   * but does not abort the others.
   */
  async write(rows: CampaignReportRow[], range: DateRange): Promise<ExportOutcome> {
    const url = `https://api.airtable.com/v0/${this.config.get('AIRTABLE_BASE_ID')}/${encodeURIComponent(this.config.get('AIRTABLE_TABLE_NAME'))}`;
    const headers = { authorization: `Bearer ${this.config.get('AIRTABLE_API_KEY')}` };
    const failedBatches: ExportOutcome['failedBatches'] = [];
    let rowsWritten = 0;

    for (const [index, batch] of chunk(rows, AIRTABLE_BATCH).entries()) {
      try {
        await this.http.request({
          method: 'PATCH',
          url,
          headers,
          body: {
            performUpsert: { fieldsToMergeOn: ['Key'] },
            typecast: true,
            records: batch.map((r) => ({
              fields: {
                Key: `${r.campaignId}:${range.from}:${range.to}`,
                Platform: r.platform,
                Campaign: r.campaignName,
                Status: r.status,
                PeriodFrom: range.from,
                PeriodTo: range.to,
                Impressions: r.impressions,
                Clicks: r.clicks,
                Spend: r.spend,
                Conversions: r.conversions,
                Installs: r.installs,
                CTR: r.ctr,
                CPA: r.cpa,
              },
            })),
          },
        });
        rowsWritten += batch.length;
      } catch (err) {
        failedBatches.push({ index, error: (err as Error).message });
      }
    }
    return { rowsWritten, location: url, failedBatches };
  }
}
