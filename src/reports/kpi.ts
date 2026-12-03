export interface RawTotals {
  impressions: number;
  clicks: number;
  spend: number;
  conversions: number;
  installs: number;
}

export interface CampaignTotals extends RawTotals {
  ctr: number | null;
  cpc: number | null;
  cpa: number | null;
  cpi: number | null;
}

const ratio = (a: number, b: number, digits = 4): number | null =>
  b > 0 ? Math.round((a / b) * 10 ** digits) / 10 ** digits : null;

export function withDerivedMetrics(t: RawTotals): CampaignTotals {
  return {
    ...t,
    spend: Math.round(t.spend * 100) / 100,
    ctr: ratio(t.clicks, t.impressions),
    cpc: ratio(t.spend, t.clicks, 2),
    cpa: ratio(t.spend, t.conversions, 2),
    cpi: ratio(t.spend, t.installs, 2),
  };
}

export interface PeriodDelta {
  metric: keyof CampaignTotals;
  current: number | null;
  previous: number | null;
  changePct: number | null;
}

export function compareTotals(current: CampaignTotals, previous: CampaignTotals): PeriodDelta[] {
  const keys: (keyof CampaignTotals)[] = [
    'spend',
    'impressions',
    'clicks',
    'conversions',
    'installs',
    'ctr',
    'cpc',
    'cpa',
    'cpi',
  ];
  return keys.map((metric) => {
    const c = current[metric];
    const p = previous[metric];
    const changePct =
      c !== null && p !== null && p !== 0 ? Math.round(((c - p) / p) * 1000) / 10 : null;
    return { metric, current: c, previous: p, changePct };
  });
}
