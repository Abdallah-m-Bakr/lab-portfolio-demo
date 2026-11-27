import { apiGet } from './client';
import type { CustomerRecord } from './customers';
import type { VisitListItemRecord } from './visits';
import type { PaymentWithVisitContextRecord } from './payments';

/**
 * Global-search API (`GET /api/v1/search?q=…`, wave FR-UX-006 + the
 * search-completion wave): ONE free-text query probed against REAL fields
 * only — customer name/phone, visit ids and doctor names, analysis
 * names/prices, payment amounts/method labels — with an exact per-category
 * total and a bounded page of rows. Server-side only: the client NEVER loads
 * a whole table to filter it locally.
 *
 * Row shapes REUSE the owning domains' DTO-free records so ONE shared columns
 * factory renders both the page and the search section: customers =
 * `CustomerRecord` (the /customers row), visits = `VisitListItemRecord` (the
 * /visits row incl. the financial envelope), payments = the /payments range
 * record. The «analyses» rows are rendered by the host page's own dedicated
 * `/analyses` probe (typed there) — the cheap /search hits for them are
 * legacy-envelope only.
 */

export interface SearchLineItemHit {
  id: string;
  name: string;
  price: string | null;
  visitId: string;
  visitAt: string;
  customerName: string;
}

export type SearchCategoryKey = 'customers' | 'visits' | 'analyses' | 'payments';

/** Discriminated union: each category's rows match its key exactly. */
export type SearchCategory =
  | { key: 'customers'; limit: number; total: number; rows: CustomerRecord[] }
  | { key: 'visits'; limit: number; total: number; rows: VisitListItemRecord[] }
  | { key: 'analyses'; limit: number; total: number; rows: SearchLineItemHit[] }
  | { key: 'payments'; limit: number; total: number; rows: PaymentWithVisitContextRecord[] };

export interface GlobalSearchEnvelope {
  data: SearchCategory[];
  query: string;
}

/**
 * `GET /search?q=…` — the LEGACY whole-envelope contract: all four
 * categories, page 1, 8 bounded rows each. Kept for tests and thin usages;
 * the results screen paginates through `getGlobalSearchCategory`.
 */
export function getGlobalSearch(q: string): Promise<GlobalSearchEnvelope> {
  const search = new URLSearchParams([['q', q]]);
  return apiGet<GlobalSearchEnvelope>(`/search?${search.toString()}`);
}

/**
 * Single-category probe of `GET /search` (customers/visits/payments/analyses).
 * The optional `range` pair (ISO instants) scopes the DATE-CARRYING domains —
 * visits by visitAt, analyses by their parent visit's visitAt, payments by
 * paidAt — so a dated screen never shows rows from outside the selected
 * period. Customers carry no date dimension: the caller hides that section
 * while a range is applied instead of pretending it was filtered.
 */
export function getGlobalSearchCategory(
  q: string,
  category: SearchCategoryKey,
  page: number,
  pageSize: number,
  range?: { from: string; to: string },
): Promise<GlobalSearchEnvelope> {
  const search = new URLSearchParams([
    ['q', q],
    ['category', category],
    ['page', String(page)],
    ['pageSize', String(pageSize)],
  ]);
  if (range !== undefined) {
    search.append('from', range.from);
    search.append('to', range.to);
  }
  return apiGet<GlobalSearchEnvelope>(`/search?${search.toString()}`);
}
