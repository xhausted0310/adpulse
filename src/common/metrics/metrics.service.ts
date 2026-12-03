import { Injectable, OnModuleInit } from '@nestjs/common';
import { Counter, Histogram, Registry, collectDefaultMetrics } from 'prom-client';

@Injectable()
export class MetricsService implements OnModuleInit {
  readonly registry = new Registry();

  readonly httpRequests = new Histogram({
    name: 'adpulse_http_request_duration_seconds',
    help: 'Incoming HTTP request duration',
    labelNames: ['method', 'route', 'status'] as const,
    buckets: [0.01, 0.05, 0.1, 0.3, 1, 3, 10],
    registers: [this.registry],
  });

  readonly externalCalls = new Histogram({
    name: 'adpulse_external_api_duration_seconds',
    help: 'Outgoing third-party API call duration',
    labelNames: ['provider', 'status'] as const,
    buckets: [0.05, 0.1, 0.3, 1, 3, 10, 30],
    registers: [this.registry],
  });

  readonly jobs = new Counter({
    name: 'adpulse_jobs_total',
    help: 'Processed queue jobs by outcome',
    labelNames: ['queue', 'outcome'] as const,
    registers: [this.registry],
  });

  readonly jobDuration = new Histogram({
    name: 'adpulse_job_duration_seconds',
    help: 'Queue job processing time',
    labelNames: ['queue'] as const,
    buckets: [0.1, 0.5, 1, 5, 15, 60, 300],
    registers: [this.registry],
  });

  readonly rowsSynced = new Counter({
    name: 'adpulse_metric_rows_synced_total',
    help: 'Daily metric rows upserted from ad platforms',
    labelNames: ['platform'] as const,
    registers: [this.registry],
  });

  readonly llmTokens = new Counter({
    name: 'adpulse_llm_tokens_total',
    help: 'LLM tokens consumed',
    labelNames: ['provider', 'direction'] as const,
    registers: [this.registry],
  });

  /** Started on module init (not in the constructor) so unit tests do not leak timers. */
  onModuleInit(): void {
    collectDefaultMetrics({ register: this.registry, prefix: 'adpulse_' });
  }

  recordExternalCall = (provider: string, status: number, durationMs: number): void => {
    this.externalCalls.observe({ provider, status: String(status) }, durationMs / 1000);
  };
}
