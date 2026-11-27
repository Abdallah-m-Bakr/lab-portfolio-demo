/**
 * Complete-list fetching for exports (export wave): the on-screen tables are
 * server-paginated (pageSize ≤ 100, clamped), but a PDF/print snapshot must
 * carry EVERY row matching the current filters — so the export path walks
 * all pages through the same plain API functions the page queries use (no
 * react-query cache writes: an export is an honest point-in-time snapshot).
 *
 * A hard cap keeps a runaway export bounded; the payload reports `capped`
 * so the document can say so instead of lying by omission.
 */

export interface PagedEnvelope<Row> {
  data: Row[];
  meta: { total: number; totalPages: number };
}

export interface FetchAllPagesOptions {
  /** Safety ceiling for one export (task-scale lab data sits far below). */
  cap?: number;
}

export interface FetchAllPagesResult<Row> {
  rows: Row[];
  /** True when the cap truncated the export (a meta line names it). */
  capped: boolean;
}

export async function fetchAllPages<Row>(
  fetchPage: (page: number) => Promise<PagedEnvelope<Row>>,
  options: FetchAllPagesOptions = {},
): Promise<FetchAllPagesResult<Row>> {
  const cap = options.cap ?? 2000;
  const rows: Row[] = [];
  let page = 1;
  let capped = false;

  for (;;) {
    const envelope = await fetchPage(page);
    rows.push(...envelope.data);
    const complete =
      envelope.data.length === 0 || rows.length >= envelope.meta.total || page >= envelope.meta.totalPages;
    if (complete) {
      break;
    }
    if (rows.length >= cap) {
      capped = true;
      break;
    }
    page += 1;
  }

  if (rows.length > cap) {
    return { rows: rows.slice(0, cap), capped: true };
  }
  return { rows, capped };
}
