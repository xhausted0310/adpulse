# AdPulse

AdPulse syncs paid-ads data. It pulls campaign metrics from **Facebook Marketing API, Google Ads API and TikTok Business API** into PostgreSQL. It exports reports to **Google Sheets, Airtable and S3**, and it uses an **LLM (Claude or Gemini)** to write grounded insights and budget recommendations.

Built with NestJS + TypeScript, Drizzle ORM, BullMQ on Redis, Docker, GitHub Actions → AWS ECS, Prometheus/Grafana, and Jest.

```mermaid
flowchart LR
  subgraph API["API process (NestJS)"]
    REST[REST controllers]
  end
  subgraph Worker["Worker process (NestJS + BullMQ)"]
    SCHED[Job scheduler<br/>cron] --> SYNCQ
    SYNCQ[sync queue] --> SYNC[SyncService]
    EXPQ[export queue] --> EXP[ExportsService]
    INSQ[insights queue] --> INS[InsightsService]
    DLQ[(dead-letter queue)]
  end
  REST -- enqueue --> SYNCQ & EXPQ & INSQ
  SYNC -- lock per account --> REDIS[(Redis)]
  SYNC -- paginate + rate limit --> FB[Facebook] & GADS[Google Ads] & TT[TikTok]
  SYNC -- upsert --> PG[(PostgreSQL)]
  EXP --> SHEETS[Google Sheets] & AIR[Airtable] & S3[(S3)]
  INS -- structured output --> LLM[Claude / Gemini]
  API & Worker -- /metrics --> PROM[Prometheus] --> GRAF[Grafana]
```

## How it covers the requirements

| Area | Where to look |
|---|---|
| **NestJS + TypeScript (strict)** | `src/app.module.ts` (API) and `src/worker.module.ts` (worker). One image, two processes |
| **PostgreSQL + typed ORM** | Drizzle schema in `src/database/schema.ts`, generated SQL migrations in `src/database/migrations` |
| **BullMQ queues, retries, DLQ** | `src/common/queues.ts` (exponential job backoff), `src/sync/sync.processor.ts` (fan-out, dead-letter queue) |
| **Idempotency** | Natural-key upserts (`campaign_daily_metrics` PK `(campaign_id, date)`), an `idempotency_key` unique index on `sync_runs` and `export_runs`, BullMQ `jobId` = idempotency key, the `Idempotency-Key` HTTP header, and the Redis `IdempotencyService` |
| **Distributed locks** | `src/common/redis/redis-lock.service.ts`: `SET NX PX` + token-checked Lua release/extend, with an auto-heartbeat |
| **REST integrations** | `src/platforms/*`: cursor (Facebook), page token (Google Ads) and page number (TikTok) pagination, all behind one opaque-cursor interface |
| **Rate limits** | Token bucket per client, `Retry-After` parsing, and throttling that platforms report in the response body rather than with a 429 (Facebook error codes 4/17/613, TikTok `40100`) |
| **Partial failures** | The sync saves data page by page and records a structured error per scope, giving a `partial` status and a retry only when it can help. Airtable writes in independent batches |
| **Google Sheets / Airtable** | `src/exports/google-sheets.target.ts` (service-account JWT, one tab per period, clear + overwrite), `src/exports/airtable.target.ts` (`performUpsert`, batches of 10, 5 rps) |
| **LLM structured output** | `src/insights/llm/claude.provider.ts` (`messages.parse` + Zod schema, refusal handling), `gemini.provider.ts` (`responseJsonSchema`), local re-validation and hallucination filtering (`insight.schema.ts`) |
| **Prompt versioning** | `src/insights/prompts/*`: prompts are immutable once published (checksum check), the active version is a database flag (rollout or rollback without a deploy), and every insight stores the prompt version that produced it |
| **Observability** | pino JSON logs with request ids and secret redaction, Prometheus metrics (`/metrics`), a provisioned Grafana dashboard |
| **Docker** | Multi-stage `Dockerfile`; `docker-compose.yml` runs Postgres, Redis, migrations, API, worker, Prometheus and Grafana |
| **CI/CD + AWS** | `.github/workflows/ci.yml` (lint, format, typecheck, tests with coverage, build, Docker build). `deploy.yml` builds and pushes to ECR via OIDC, runs migrations as an ECS task, then deploys the API and worker ECS services |
| **Jest** | 63 unit tests over retry/backoff, rate limiting, pagination, locks, idempotency, sync partial-failure paths, platform mappers, LLM output handling and prompt rendering |

## Quick start

```bash
cp .env.example .env
docker compose up --build
```

By default every platform uses the built-in **mock ad network** (`USE_MOCK_PLATFORMS=true`). It is deterministic and paginated, and it randomly returns 429/503 so the retry paths are exercised. Three demo accounts are seeded.

| Service | URL |
|---|---|
| API | http://localhost:3000 |
| Worker health/metrics | http://localhost:3011/health |
| Prometheus | http://localhost:9090 |
| Grafana | http://localhost:3002 (dashboard "AdPulse — Overview") |

Host ports can be changed with `API_HOST_PORT`, `WORKER_HOST_PORT` and `GRAFANA_HOST_PORT`.

Local development without Docker for the app itself:

```bash
npm ci
docker compose up -d postgres redis
npm run build && npm run db:migrate && npm run db:seed
npm run dev          # API
npm run dev:worker   # worker
```

## API

```bash
# Register an ad account (idempotent on platform + externalId)
curl -X POST localhost:3000/accounts -H 'content-type: application/json' \
  -d '{"platform":"facebook","externalId":"1234567890","name":"Main FB account"}'

# Trigger a sync (safe to retry with the same Idempotency-Key)
curl -X POST localhost:3000/accounts/<id>/sync -H 'Idempotency-Key: 7f3c...' \
  -H 'content-type: application/json' -d '{"from":"2026-11-01","to":"2026-11-30"}'
curl localhost:3000/accounts/<id>/sync/runs

# Report with CTR / CPC / CPA / CPI
curl 'localhost:3000/reports/campaigns?from=2026-11-01&to=2026-11-30'

# Export (google_sheets | airtable | s3)
curl -X POST localhost:3000/exports -H 'content-type: application/json' \
  -d '{"target":"airtable","from":"2026-11-01","to":"2026-11-30"}'

# LLM insights (optionally pin a prompt version)
curl -X POST localhost:3000/accounts/<id>/insights -H 'content-type: application/json' \
  -d '{"from":"2026-11-24","to":"2026-11-30"}'
curl localhost:3000/accounts/<id>/insights
curl localhost:3000/prompts
curl -X POST localhost:3000/prompts/1/activate     # roll back to v1
```

## Design notes

**Two layers of retries.**
- Inside a job, `HttpClient` retries one request with exponential backoff and full jitter, and honours `Retry-After`.
- Around the job, BullMQ retries the whole job (5 attempts, exponential).
- Errors are classified as `TransientError`, `RateLimitError` or `PermanentError`, so a 400 or an LLM refusal is never retried. After the last attempt the job is copied to the `dead-letter` queue.

**Why retrying a sync is safe.** Every write is an upsert on a natural key, so a re-run converges to the same state. Ad platforms restate recent days (late-attributed conversions), so each sync deliberately re-pulls a lookback window (`SYNC_LOOKBACK_DAYS`).

**Locks.** Each account is synced under a Redis lock with a unique token.
- Release and extend run as Lua compare-and-delete, so a worker whose lock expired cannot delete someone else's lock.
- A heartbeat extends the lock at TTL/3 during long syncs.
- A single Redis primary is assumed. Independent masters would need Redlock.

**Partial failures.**
- Metrics are saved after each page. If page 7 of 10 fails, pages 1–6 stay and the run is marked `partial`.
- The job is retried only when the error is retryable.
- Rows for unknown campaigns are skipped and reported, but do not trigger a retry.

**LLM output is untrusted input.**
- The schema is enforced by the provider (structured outputs) and re-validated with Zod.
- Findings that reference campaigns absent from the input are dropped, and budget changes are clamped.
- Token usage is exported as a Prometheus metric.
- Claude runs with adaptive thinking, `effort: medium` and server-side refusal fallbacks.

## Testing

```bash
npm test          # unit tests
npm run test:cov  # with coverage
npm run lint && npm run typecheck
```

## Deployment (AWS)

The `deploy.yml` workflow is off until the repository variable `AWS_DEPLOY_ENABLED=true` is set. It also needs:

- Secret `AWS_DEPLOY_ROLE_ARN`: an IAM role trusted for GitHub OIDC
- Variables `AWS_REGION`, `ECR_REPOSITORY`, `ECS_CLUSTER`, `ECS_NETWORK_CONFIGURATION`
- The ECS services `adpulse-api` and `adpulse-worker`, plus the SSM parameters referenced in `infra/aws/task-definition.*.json`

## Project layout

```
src/
  accounts/      ad account registry
  sync/          sync service, BullMQ processor, scheduler, repository
  platforms/     Facebook / Google Ads / TikTok / mock clients + pagination
  reports/       aggregated KPIs
  exports/       Google Sheets, Airtable, S3 targets
  insights/      LLM providers, structured-output schema, versioned prompts
  common/        http client (retry, rate limit), Redis lock & idempotency, metrics, logging
  database/      Drizzle schema, migrations, seed
infra/           Prometheus, Grafana, ECS task definitions
```
