import { Inject, Injectable, Logger } from '@nestjs/common';
import { desc, eq } from 'drizzle-orm';
import { AccountsService } from '../accounts/accounts.service';
import { toIsoDate } from '../common/dates';
import { MetricsService } from '../common/metrics/metrics.service';
import { DB } from '../database/database.constants';
import type { Database } from '../database/database.module';
import { insights } from '../database/schema';
import type { DateRange } from '../platforms/ad-platform.interface';
import { compareTotals, RawTotals, withDerivedMetrics } from '../reports/kpi';
import { CampaignReportRow, ReportsService } from '../reports/reports.service';
import { insightSchema, sanitizeInsight } from './insight.schema';
import { LLM_PROVIDER, LlmProvider } from './llm/llm-provider.interface';
import { PromptRegistry, renderTemplate } from './prompts/prompt-registry.service';

export const INSIGHT_PROMPT = 'campaign-insights';
const MAX_CAMPAIGNS_IN_PROMPT = 50;

export function previousPeriod(range: DateRange): DateRange {
  const from = new Date(`${range.from}T00:00:00Z`);
  const to = new Date(`${range.to}T00:00:00Z`);
  const days = Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1;
  const prevTo = new Date(from);
  prevTo.setUTCDate(prevTo.getUTCDate() - 1);
  const prevFrom = new Date(prevTo);
  prevFrom.setUTCDate(prevFrom.getUTCDate() - (days - 1));
  return { from: toIsoDate(prevFrom), to: toIsoDate(prevTo) };
}

function sumTotals(rows: RawTotals[]): RawTotals {
  return rows.reduce(
    (acc, r) => ({
      impressions: acc.impressions + r.impressions,
      clicks: acc.clicks + r.clicks,
      spend: acc.spend + r.spend,
      conversions: acc.conversions + r.conversions,
      installs: acc.installs + r.installs,
    }),
    { impressions: 0, clicks: 0, spend: 0, conversions: 0, installs: 0 },
  );
}

@Injectable()
export class InsightsService {
  private readonly logger = new Logger(InsightsService.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(LLM_PROVIDER) private readonly llm: LlmProvider,
    private readonly prompts: PromptRegistry,
    private readonly reports: ReportsService,
    private readonly accounts: AccountsService,
    private readonly metrics: MetricsService,
  ) {}

  buildCampaignPayload(current: CampaignReportRow[], previous: CampaignReportRow[]) {
    const prevById = new Map(previous.map((p) => [p.campaignId, p]));
    return current.slice(0, MAX_CAMPAIGNS_IN_PROMPT).map((c) => {
      const p = prevById.get(c.campaignId);
      return {
        campaignExternalId: c.campaignExternalId,
        name: c.campaignName,
        status: c.status,
        spend: c.spend,
        impressions: c.impressions,
        clicks: c.clicks,
        conversions: c.conversions,
        installs: c.installs,
        ctr: c.ctr,
        cpa: c.cpa,
        cpi: c.cpi,
        previous: p ? { spend: p.spend, conversions: p.conversions, ctr: p.ctr, cpa: p.cpa } : null,
      };
    });
  }

  async generate(accountId: string, range: DateRange, promptVersion?: number) {
    const account = await this.accounts.get(accountId);
    const prompt = promptVersion
      ? await this.prompts.get(INSIGHT_PROMPT, promptVersion)
      : await this.prompts.getActive(INSIGHT_PROMPT);

    const [current, previous] = await Promise.all([
      this.reports.campaignReport(range, accountId),
      this.reports.campaignReport(previousPeriod(range), accountId),
    ]);
    if (current.length === 0)
      throw new Error(`No metrics for account ${accountId} in ${range.from}..${range.to}`);

    const campaigns = this.buildCampaignPayload(current, previous);
    const deltas = compareTotals(
      withDerivedMetrics(sumTotals(current)),
      withDerivedMetrics(sumTotals(previous)),
    );

    const user = renderTemplate(prompt.template, {
      accountName: account.name,
      platform: account.platform,
      currency: account.currency,
      periodFrom: range.from,
      periodTo: range.to,
      accountDeltas: deltas
        .map((d) => `${d.metric}: ${d.current} (prev ${d.previous}, ${d.changePct ?? 'n/a'}%)`)
        .join('\n'),
      campaigns: JSON.stringify(campaigns, null, 1),
    });

    const result = await this.llm.generateStructured({
      system: prompt.system,
      user,
      schema: insightSchema,
    });
    this.metrics.llmTokens.inc(
      { provider: result.provider, direction: 'input' },
      result.inputTokens,
    );
    this.metrics.llmTokens.inc(
      { provider: result.provider, direction: 'output' },
      result.outputTokens,
    );

    const { insight, dropped } = sanitizeInsight(
      result.data,
      new Set(campaigns.map((c) => c.campaignExternalId)),
    );
    if (dropped > 0)
      this.logger.warn(
        { accountId, dropped, promptVersion: prompt.version },
        'dropped ungrounded LLM items',
      );

    const [row] = await this.db
      .insert(insights)
      .values({
        accountId,
        promptName: prompt.name,
        promptVersion: prompt.version,
        provider: result.provider,
        model: result.model,
        periodFrom: range.from,
        periodTo: range.to,
        payload: insight,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
      })
      .returning();
    return row;
  }

  list(accountId: string) {
    return this.db
      .select()
      .from(insights)
      .where(eq(insights.accountId, accountId))
      .orderBy(desc(insights.createdAt))
      .limit(20);
  }
}
