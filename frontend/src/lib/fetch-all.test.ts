import { describe, expect, it } from 'vitest';
import { fetchAllPages, type PagedEnvelope } from './fetch-all';

function envelope(rows: number[], total: number, totalPages: number): PagedEnvelope<number> {
  return { data: rows, meta: { total, totalPages } };
}

describe('fetchAllPages', () => {
  it('walks every page until the server total is collected', async () => {
    const pages = [envelope([1, 2], 5, 3), envelope([3, 4], 5, 3), envelope([5], 5, 3)];
    let calls = 0;
    const result = await fetchAllPages(async () => {
      const page = pages[calls];
      calls += 1;
      if (page === undefined) {
        throw new Error('unexpected extra page');
      }
      return page;
    });
    expect(calls).toBe(3);
    expect(result).toEqual({ rows: [1, 2, 3, 4, 5], capped: false });
  });

  it('stops on an empty page even when the total disagrees', async () => {
    const result = await fetchAllPages(async () => envelope([], 10, 5));
    expect(result).toEqual({ rows: [], capped: false });
  });

  it('reports capped and truncates at the cap', async () => {
    // Every page returns 100 rows forever with a huge total — the loop can
    // only leave through the cap.
    const result = await fetchAllPages(
      async () =>
        envelope(
          Array.from({ length: 100 }, (_, i) => i),
          1_000_000,
          10_000,
        ),
      {
        cap: 250,
      },
    );
    expect(result.capped).toBe(true);
    expect(result.rows).toHaveLength(250);
  });
});
