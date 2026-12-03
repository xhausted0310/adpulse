import { paginate } from './paginate';

async function collect<T>(gen: AsyncGenerator<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const x of gen) out.push(x);
  return out;
}

describe('paginate', () => {
  it('follows cursors until the last page', async () => {
    const pages: Record<string, { items: number[]; nextCursor?: string }> = {
      start: { items: [1, 2], nextCursor: 'b' },
      b: { items: [3], nextCursor: 'c' },
      c: { items: [4] },
    };
    const result = await collect(paginate(async (cursor) => pages[cursor ?? 'start']));
    expect(result.flatMap((p) => p.items)).toEqual([1, 2, 3, 4]);
    expect(result.map((p) => p.pageIndex)).toEqual([0, 1, 2]);
  });

  it('detects cursor loops', async () => {
    await expect(
      collect(paginate(async () => ({ items: [], nextCursor: 'same' }))),
    ).rejects.toThrow(/loop/);
  });

  it('enforces maxPages', async () => {
    let n = 0;
    await expect(
      collect(paginate(async () => ({ items: [], nextCursor: String(n++) }), { maxPages: 3 })),
    ).rejects.toThrow(/maxPages/);
  });
});
