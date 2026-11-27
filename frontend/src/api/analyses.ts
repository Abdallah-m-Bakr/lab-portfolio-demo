import { apiGet } from './client';
import type { PageMeta } from './customers';

/**
 * Analyses(=line-item) search API (Phase 07 — FR-SEARCH-002): one read
 * endpoint joined to visit+customer context. Everything the UI never computes
 * stays on the wire as-is: money as exact strings (DR-14), instants ISO.
 * The `totals` aggregate covers the WHOLE matched set — never a page slice —
 * and is rendered verbatim (A-03: no client-side Σ).
 */

export interface AnalysisSearchRow {
  id: string;
  name: string;
  /** Exact money string of THIS analysis (DR-14), or null when unpriced (DR-53). */
  price: string | null;
  visit: {
    id: string;
    visitAt: string;
    customer: { id: string; name: string; phone: string };
    /** The visit's full financial state (all items / all payments). */
    totals: {
      visitTotal: string;
      totalSource: 'manual' | 'items';
      totalState: 'complete' | 'partial';
      paid: string;
      settled: string;
      outstanding: string;
    };
  };
}

/** Whole-filter-set aggregate of the search (FR-REPORT-003; DR-53 adds unpriced). */
export interface AnalysisSearchTotals {
  matchingItems: number;
  /** Σ price over the PRICED matched rows — unpriced rows are never 0 (DR-53). */
  priceTotal: string;
  /** Matched rows with no price — counted here, excluded from `priceTotal`. */
  unpricedItems: number;
}

export interface AnalysisSearchEnvelope {
  data: AnalysisSearchRow[];
  meta: PageMeta;
  totals: AnalysisSearchTotals;
}

export interface AnalysisSearchParams {
  /** Case-insensitive contains on item names (sent as `name`). */
  name?: string;
  /** Inclusive visitAt window start (ISO). Sent only when the pair is complete. */
  from?: string;
  /** Inclusive visitAt window end (ISO). Sent only when the pair is complete. */
  to?: string;
  page?: number;
  pageSize?: number;
}

/** `GET /analyses` — analysis search with joined visit/customer context. */
export function searchAnalyses(params: AnalysisSearchParams): Promise<AnalysisSearchEnvelope> {
  const search = new URLSearchParams();
  if (params.name !== undefined && params.name !== '') {
    search.append('name', params.name);
  }
  if (params.from !== undefined) {
    search.append('from', params.from);
  }
  if (params.to !== undefined) {
    search.append('to', params.to);
  }
  if (params.page !== undefined) {
    search.append('page', String(params.page));
  }
  if (params.pageSize !== undefined) {
    search.append('pageSize', String(params.pageSize));
  }
  const suffix = search.size > 0 ? `?${search.toString()}` : '';
  return apiGet<AnalysisSearchEnvelope>(`/analyses${suffix}`);
}
