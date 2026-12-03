const escape = (v: unknown): string => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCsv<T extends object>(rows: T[], columns: readonly (keyof T)[]): string {
  const header = columns.map((c) => escape(c)).join(',');
  const body = rows.map((r) => columns.map((c) => escape(r[c])).join(','));
  return [header, ...body].join('\n') + '\n';
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
