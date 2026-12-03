import { Insight, insightSchema, sanitizeInsight } from './insight.schema';

const base: Insight = {
  summary: 's',
  overallHealth: 'watch',
  findings: [
    { campaignExternalId: 'c1', severity: 'warning', metric: 'cpa', title: 't', detail: 'd' },
    {
      campaignExternalId: 'hallucinated',
      severity: 'critical',
      metric: 'spend',
      title: 't',
      detail: 'd',
    },
  ],
  budgetRecommendations: [
    { campaignExternalId: 'c1', action: 'increase', changePct: 500, rationale: 'r' },
    { campaignExternalId: 'c2', action: 'pause', changePct: 0, rationale: 'r' },
  ],
};

describe('sanitizeInsight', () => {
  it('drops items that reference unknown campaigns and clamps budget changes', () => {
    const { insight, dropped } = sanitizeInsight(base, new Set(['c1', 'c2']));
    expect(dropped).toBe(1);
    expect(insight.findings.map((f) => f.campaignExternalId)).toEqual(['c1']);
    expect(insight.budgetRecommendations).toEqual([
      expect.objectContaining({ campaignExternalId: 'c1', changePct: 200 }),
      expect.objectContaining({ campaignExternalId: 'c2', changePct: -100 }),
    ]);
  });
});

describe('insightSchema', () => {
  it('rejects invalid enum values', () => {
    expect(insightSchema.safeParse({ ...base, overallHealth: 'great' }).success).toBe(false);
  });
});
