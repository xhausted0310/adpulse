import type { PromptDefinition } from './prompt-definition';

export const campaignInsightsV1: PromptDefinition = {
  name: 'campaign-insights',
  version: 1,
  system:
    'You are a performance-marketing analyst. You review paid campaign data and write concise, numeric findings for a media buyer.',
  template: `Analyse the ad account "{{accountName}}" ({{platform}}) for {{periodFrom}}..{{periodTo}}.

Account totals vs previous period:
{{accountDeltas}}

Campaigns (JSON):
{{campaigns}}

List the most important findings and a budget recommendation per campaign.`,
};
