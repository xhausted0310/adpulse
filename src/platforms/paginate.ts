import type { Page } from './ad-platform.interface';

export interface PaginateOptions {
  maxPages?: number;
}

/**
 * Walks an opaque-cursor API page by page.
 * Guards against two real-world bugs: APIs that return the same cursor forever,
 * and unbounded result sets.
 */
export async function* paginate<T>(
  fetchPage: (cursor?: string) => Promise<Page<T>>,
  { maxPages = 1_000 }: PaginateOptions = {},
): AsyncGenerator<Page<T> & { pageIndex: number }> {
  const seen = new Set<string>();
  let cursor: string | undefined;
  for (let pageIndex = 0; pageIndex < maxPages; pageIndex++) {
    const page = await fetchPage(cursor);
    yield { ...page, pageIndex };
    if (!page.nextCursor) return;
    if (seen.has(page.nextCursor))
      throw new Error(`Pagination loop detected at cursor ${page.nextCursor}`);
    seen.add(page.nextCursor);
    cursor = page.nextCursor;
  }
  throw new Error(`Pagination exceeded maxPages=${maxPages}`);
}
