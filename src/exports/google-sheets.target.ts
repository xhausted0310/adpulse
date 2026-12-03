import { Injectable } from '@nestjs/common';
import { GoogleAuth } from 'google-auth-library';
import { PermanentError } from '../common/errors/errors';
import { HttpClient } from '../common/http/http-client';
import { TokenBucket } from '../common/http/token-bucket';
import { MetricsService } from '../common/metrics/metrics.service';
import { AppConfig } from '../config/app-config.service';
import type { DateRange } from '../platforms/ad-platform.interface';
import type { CampaignReportRow } from '../reports/reports.service';
import { ExportOutcome, ExportTarget, REPORT_COLUMNS } from './export-target.interface';

/**
 * Writes one tab per reporting period. Clear + overwrite keeps the export
 * idempotent: re-running the same period yields the same sheet.
 */
@Injectable()
export class GoogleSheetsTarget implements ExportTarget {
  readonly name = 'google_sheets' as const;
  private readonly http: HttpClient;
  private auth?: GoogleAuth;

  constructor(
    private readonly config: AppConfig,
    metrics: MetricsService,
  ) {
    // Sheets quota: 60 write requests / minute / user.
    this.http = new HttpClient({
      provider: 'google_sheets',
      limiter: new TokenBucket(5, 1),
      onRequest: metrics.recordExternalCall,
    });
  }

  isConfigured(): boolean {
    return Boolean(
      this.config.get('GOOGLE_SERVICE_ACCOUNT_JSON') &&
      this.config.get('GOOGLE_SHEETS_SPREADSHEET_ID'),
    );
  }

  private async token(): Promise<string> {
    this.auth ??= new GoogleAuth({
      credentials: JSON.parse(this.config.get('GOOGLE_SERVICE_ACCOUNT_JSON')!) as Record<
        string,
        string
      >,
      scopes: ['https://www.googleapis.com/auth/spreadsheets'],
    });
    const token = await this.auth.getAccessToken();
    if (!token) throw new PermanentError('Could not obtain Google access token', 'google_sheets');
    return token;
  }

  async write(rows: CampaignReportRow[], range: DateRange): Promise<ExportOutcome> {
    const spreadsheetId = this.config.get('GOOGLE_SHEETS_SPREADSHEET_ID')!;
    const base = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}`;
    const headers = { authorization: `Bearer ${await this.token()}` };
    const tab = `report_${range.from}_${range.to}`;

    try {
      await this.http.request({
        method: 'POST',
        url: `${base}:batchUpdate`,
        headers,
        body: { requests: [{ addSheet: { properties: { title: tab } } }] },
      });
    } catch (err) {
      if (!(err instanceof PermanentError && /already exists/i.test(err.message))) throw err;
    }

    const a1 = `'${tab}'!A1`;
    await this.http.request({
      method: 'POST',
      url: `${base}/values/${encodeURIComponent(`'${tab}'`)}:clear`,
      headers,
      body: {},
    });
    const values = [
      REPORT_COLUMNS as readonly string[],
      ...rows.map((r) => REPORT_COLUMNS.map((c) => r[c] ?? '')),
    ];
    await this.http.request({
      method: 'PUT',
      url: `${base}/values/${encodeURIComponent(a1)}`,
      query: { valueInputOption: 'RAW' },
      headers,
      body: { range: a1, majorDimension: 'ROWS', values },
    });

    return {
      rowsWritten: rows.length,
      location: `https://docs.google.com/spreadsheets/d/${spreadsheetId}#${tab}`,
      failedBatches: [],
    };
  }
}
