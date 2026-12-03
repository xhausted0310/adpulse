import { Module } from '@nestjs/common';
import { ReportsModule } from '../reports/reports.module';
import { AirtableTarget } from './airtable.target';
import { EXPORT_TARGETS, ExportTarget } from './export-target.interface';
import { ExportsService } from './exports.service';
import { GoogleSheetsTarget } from './google-sheets.target';
import { S3Target } from './s3.target';

@Module({
  imports: [ReportsModule],
  providers: [
    GoogleSheetsTarget,
    AirtableTarget,
    S3Target,
    {
      provide: EXPORT_TARGETS,
      inject: [GoogleSheetsTarget, AirtableTarget, S3Target],
      useFactory: (...targets: ExportTarget[]) => targets,
    },
    ExportsService,
  ],
  exports: [ExportsService],
})
export class ExportsModule {}
