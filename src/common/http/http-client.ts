import { errorFromStatus, TransientError } from '../errors/errors';
import { parseRetryAfter } from './retry-after';
import { RetryOptions, withRetry } from './retry';
import { TokenBucket } from './token-bucket';

export interface HttpRequest {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  url: string;
  headers?: Record<string, string>;
  query?: Record<string, string | number | undefined>;
  body?: unknown;
  timeoutMs?: number;
}

export type FetchFn = typeof fetch;

export interface HttpClientOptions {
  provider: string;
  limiter?: TokenBucket;
  retry?: Partial<RetryOptions>;
  fetchFn?: FetchFn;
  /** Some APIs (Facebook) signal throttling with a 200/400 + error code instead of 429. */
  detectThrottle?: (status: number, body: unknown) => number | undefined;
  onRequest?: (provider: string, status: number, durationMs: number) => void;
}

/**
 * Thin fetch wrapper shared by every third-party integration:
 * rate limiting -> timeout -> status mapping -> retry with backoff.
 */
export class HttpClient {
  private readonly fetchFn: FetchFn;
  private readonly retry: RetryOptions;

  constructor(private readonly opts: HttpClientOptions) {
    this.fetchFn = opts.fetchFn ?? fetch;
    this.retry = { retries: 4, baseDelayMs: 500, maxDelayMs: 30_000, ...opts.retry };
  }

  async request<T>(req: HttpRequest): Promise<T> {
    return withRetry(() => this.once<T>(req), this.retry);
  }

  private buildUrl(req: HttpRequest): string {
    const url = new URL(req.url);
    for (const [k, v] of Object.entries(req.query ?? {})) {
      if (v !== undefined) url.searchParams.set(k, String(v));
    }
    return url.toString();
  }

  private async once<T>(req: HttpRequest): Promise<T> {
    await this.opts.limiter?.take();
    const started = Date.now();
    let res: Response;
    try {
      res = await this.fetchFn(this.buildUrl(req), {
        method: req.method ?? 'GET',
        headers: {
          ...(req.body !== undefined ? { 'content-type': 'application/json' } : {}),
          ...req.headers,
        },
        body: req.body !== undefined ? JSON.stringify(req.body) : undefined,
        signal: AbortSignal.timeout(req.timeoutMs ?? 30_000),
      });
    } catch (err) {
      throw new TransientError(
        `${this.opts.provider} network error: ${(err as Error).message}`,
        this.opts.provider,
        undefined,
        {
          cause: err,
        },
      );
    }
    this.opts.onRequest?.(this.opts.provider, res.status, Date.now() - started);

    const text = await res.text();
    const parsed: unknown = text ? safeJson(text) : undefined;

    const throttleMs = this.opts.detectThrottle?.(res.status, parsed);
    const retryAfter = throttleMs ?? parseRetryAfter(res.headers.get('retry-after'));

    if (!res.ok || throttleMs !== undefined) {
      if (res.status === 429 || throttleMs !== undefined) this.opts.limiter?.drain();
      const status = throttleMs !== undefined ? 429 : res.status;
      throw errorFromStatus(this.opts.provider, status, text, retryAfter);
    }
    return parsed as T;
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
