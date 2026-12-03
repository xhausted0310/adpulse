import type { DefaultJobOptions } from 'bullmq';

export const QUEUES = {
  SYNC: 'sync',
  EXPORT: 'export',
  INSIGHTS: 'insights',
  DEAD_LETTER: 'dead-letter',
} as const;

export const JOBS = {
  SYNC_ALL: 'sync-all',
  SYNC_ACCOUNT: 'sync-account',
  EXPORT_REPORT: 'export-report',
  GENERATE_INSIGHT: 'generate-insight',
} as const;

/** Exponential backoff for job-level retries (on top of per-request retries inside the HTTP client). */
export const DEFAULT_JOB_OPTIONS: DefaultJobOptions = {
  attempts: 5,
  backoff: { type: 'exponential', delay: 5_000 },
  removeOnComplete: { age: 24 * 3600, count: 1_000 },
  removeOnFail: { age: 7 * 24 * 3600 },
};

export interface DeadLetterPayload {
  queue: string;
  jobName: string;
  jobId?: string;
  data: unknown;
  failedReason: string;
  attemptsMade: number;
}
