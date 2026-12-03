import { z } from 'zod';

/**
 * Contract for the LLM's structured output. The same schema is sent to the
 * provider as JSON Schema AND re-validated locally — never trust the model blindly.
 */
export const insightSchema = z.object({
  summary: z.string().describe('2-4 sentence executive summary of the period'),
  overallHealth: z.enum(['good', 'watch', 'critical']),
  findings: z
    .array(
      z.object({
        campaignExternalId: z
          .string()
          .describe('Must be one of the campaign IDs present in the input data'),
        severity: z.enum(['info', 'warning', 'critical']),
        metric: z.enum(['spend', 'ctr', 'cpc', 'cpa', 'cpi', 'conversions', 'installs']),
        title: z.string(),
        detail: z.string().describe('Explain the finding using numbers from the input'),
      }),
    )
    .describe('Most important observations, ordered by severity'),
  budgetRecommendations: z.array(
    z.object({
      campaignExternalId: z.string(),
      action: z.enum(['increase', 'decrease', 'pause', 'keep']),
      changePct: z
        .number()
        .describe('Suggested budget change in percent; 0 for keep, -100 for pause'),
      rationale: z.string(),
    }),
  ),
});

export type Insight = z.infer<typeof insightSchema>;

/**
 * Post-validation the JSON schema cannot express: drop references to campaigns
 * that were not in the input (hallucinations) and clamp budget changes.
 */
export function sanitizeInsight(
  insight: Insight,
  knownCampaignIds: Set<string>,
): { insight: Insight; dropped: number } {
  const findings = insight.findings.filter((f) => knownCampaignIds.has(f.campaignExternalId));
  const budgetRecommendations = insight.budgetRecommendations
    .filter((b) => knownCampaignIds.has(b.campaignExternalId))
    .map((b) => ({
      ...b,
      changePct:
        b.action === 'pause'
          ? -100
          : b.action === 'keep'
            ? 0
            : Math.max(-90, Math.min(200, b.changePct)),
    }));
  const dropped =
    insight.findings.length -
    findings.length +
    (insight.budgetRecommendations.length - budgetRecommendations.length);
  return { insight: { ...insight, findings, budgetRecommendations }, dropped };
}
