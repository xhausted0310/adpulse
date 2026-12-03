import type { PromptDefinition } from './prompt-definition';

/**
 * v2: adds explicit grounding rules after v1 produced findings for campaigns
 * that were not in the input and vague, number-free details.
 */
export const campaignInsightsV2: PromptDefinition = {
  name: 'campaign-insights',
  version: 2,
  system: `You are a senior performance-marketing analyst reviewing paid campaign data for a media buyer.
Your findings drive real budget changes, so every claim must be grounded in the numbers provided.`,
  template: `<account>
name: {{accountName}}
platform: {{platform}}
currency: {{currency}}
period: {{periodFrom}} .. {{periodTo}} (compared with the previous period of equal length)
</account>

<account_totals_vs_previous_period>
{{accountDeltas}}
</account_totals_vs_previous_period>

<campaigns>
{{campaigns}}
</campaigns>

Review the campaigns and produce findings and budget recommendations.

Guidelines:
- Only reference campaigns by the campaignExternalId values that appear in <campaigns>.
- Quote the relevant numbers (spend, CPA, CTR, change %) in each finding's detail.
- Prioritise by money at stake: a 30% CPA increase on the top-spending campaign matters more than a CTR dip on a small one.
- Treat campaigns with fewer than 1000 impressions as low-signal and say so instead of drawing strong conclusions.
- Recommend "pause" only when spend is material and conversions are zero or CPA is far above the account average.`,
};
