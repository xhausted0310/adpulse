import { lookbackRange } from '../common/dates';
import { previousPeriod } from '../insights/insights.service';
import { compareTotals, withDerivedMetrics } from './kpi';

describe('KPIs', () => {
  it('derives CTR / CPC / CPA / CPI and handles division by zero', () => {
    expect(
      withDerivedMetrics({ impressions: 1000, clicks: 20, spend: 50, conversions: 5, installs: 0 }),
    ).toEqual({
      impressions: 1000,
      clicks: 20,
      spend: 50,
      conversions: 5,
      installs: 0,
      ctr: 0.02,
      cpc: 2.5,
      cpa: 10,
      cpi: null,
    });
  });

  it('computes period-over-period change in percent', () => {
    const cur = withDerivedMetrics({
      impressions: 0,
      clicks: 0,
      spend: 150,
      conversions: 10,
      installs: 0,
    });
    const prev = withDerivedMetrics({
      impressions: 0,
      clicks: 0,
      spend: 100,
      conversions: 10,
      installs: 0,
    });
    const spend = compareTotals(cur, prev).find((d) => d.metric === 'spend');
    expect(spend?.changePct).toBe(50);
  });
});

describe('date windows', () => {
  it('lookbackRange ends yesterday and spans N days', () => {
    expect(lookbackRange(7, new Date('2026-03-10T12:00:00Z'))).toEqual({
      from: '2026-03-03',
      to: '2026-03-09',
    });
  });

  it('previousPeriod returns the equal-length window right before', () => {
    expect(previousPeriod({ from: '2026-03-03', to: '2026-03-09' })).toEqual({
      from: '2026-02-24',
      to: '2026-03-02',
    });
  });
});
