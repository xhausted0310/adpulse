/**
 * Error taxonomy used across integrations. The distinction drives retry policy:
 *  - TransientError: network blips, 5xx — safe to retry with backoff.
 *  - RateLimitError: 429 / platform throttling — retry after the hinted delay.
 *  - PermanentError: 4xx validation/auth — retrying will not help.
 */
export class IntegrationError extends Error {
  constructor(
    message: string,
    readonly provider: string,
    readonly status?: number,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = new.target.name;
  }
}

export class TransientError extends IntegrationError {}

export class PermanentError extends IntegrationError {}

export class RateLimitError extends TransientError {
  constructor(
    message: string,
    provider: string,
    readonly retryAfterMs: number,
    status = 429,
  ) {
    super(message, provider, status);
  }
}

export function isRetryable(err: unknown): boolean {
  if (err instanceof PermanentError) return false;
  if (err instanceof TransientError) return true;
  // Unknown errors (e.g. fetch network failures) are treated as transient.
  return !(err instanceof IntegrationError);
}

/** Maps an HTTP status to the right error class. */
export function errorFromStatus(
  provider: string,
  status: number,
  body: string,
  retryAfterMs?: number,
): IntegrationError {
  const msg = `${provider} responded ${status}: ${body.slice(0, 500)}`;
  if (status === 429) return new RateLimitError(msg, provider, retryAfterMs ?? 1_000);
  if (status >= 500 || status === 408) return new TransientError(msg, provider, status);
  return new PermanentError(msg, provider, status);
}
