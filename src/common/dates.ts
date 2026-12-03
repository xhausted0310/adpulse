import type { DateRange } from '../platforms/ad-platform.interface';

export const toIsoDate = (d: Date): string => d.toISOString().slice(0, 10);

/** Ad platforms restate recent days (late conversions), so every sync re-pulls a lookback window. */
export function lookbackRange(days: number, now: Date = new Date()): DateRange {
  const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1));
  const from = new Date(to);
  from.setUTCDate(from.getUTCDate() - (days - 1));
  return { from: toIsoDate(from), to: toIsoDate(to) };
}
