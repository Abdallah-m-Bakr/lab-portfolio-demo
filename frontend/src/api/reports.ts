import { apiGet } from './client';
import type { PageMeta } from './customers';
import type { PaymentMethodRecord } from './paymentMethods';

/**
 * Reports API (Phase 06 — FR-REPORT-004/005/006 + wave FR-UX-007): every
 * figure is server-derived (FR-REPORT-007); the two axes stay strictly
 * separated via the labeled response shapes (`paymentAxis` / visit-axis
 * rows), so no UI can show one under the other's heading (DR-19). The wave
 * adds `totalSettled` (Σ VisitAdjustment, never a payment) to the visit axis
 * — the outstanding definition becomes billed − paid − settled everywhere.
 */

export interface ReportsSummaryEnvelope {
  data: {
    visitAxis: {
      visitCount: number;
      totalBilled: string;
      totalPaid: string;
      /** Σ settlements of the window's visits (wave DR-52 — never a payment). */
      totalSettled: string;
      totalOutstanding: string;
    };
    paymentAxis: {
      /** Σ payments whose paidAt ∈ [payFrom, payTo] — the collections axis. */
      totalCollected: string;
    };
  };
}

/** `GET /reports/summary` — the per-axis aggregates (COLLECTIONS = paymentAxis). */
export function getReportsSummary(params: {
  payFrom?: string;
  payTo?: string;
  visitFrom?: string;
  visitTo?: string;
}): Promise<ReportsSummaryEnvelope> {
  const search = new URLSearchParams();
  if (params.payFrom !== undefined) {
    search.append('payFrom', params.payFrom);
  }
  if (params.payTo !== undefined) {
    search.append('payTo', params.payTo);
  }
  if (params.visitFrom !== undefined) {
    search.append('visitFrom', params.visitFrom);
  }
  if (params.visitTo !== undefined) {
    search.append('visitTo', params.visitTo);
  }
  const suffix = search.size > 0 ? `?${search.toString()}` : '';
  return apiGet<ReportsSummaryEnvelope>(`/reports/summary${suffix}`);
}

export interface OutstandingVisitRow {
  visitId: string;
  visitAt: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  visitTotal: string;
  paid: string;
  /** Σ settlements of this visit (wave DR-52 — shown for honest balances). */
  settled: string;
  outstanding: string;
}

export interface OutstandingReportEnvelope {
  data: OutstandingVisitRow[];
  meta: PageMeta;
  /** Aggregate over ALL matching visits of the filter (not only this page). */
  totals: { matchingVisits: number; outstandingAggregate: string };
}

/** `GET /reports/outstanding` — visits with outstanding > 0 (FR-REPORT-005). */
export function getOutstandingReport(params: {
  from?: string;
  to?: string;
  includeFullyPaid?: boolean;
  page?: number;
  pageSize?: number;
}): Promise<OutstandingReportEnvelope> {
  const search = new URLSearchParams();
  if (params.from !== undefined) {
    search.append('from', params.from);
  }
  if (params.to !== undefined) {
    search.append('to', params.to);
  }
  if (params.includeFullyPaid !== undefined) {
    search.append('includeFullyPaid', params.includeFullyPaid ? 'true' : 'false');
  }
  if (params.page !== undefined) {
    search.append('page', String(params.page));
  }
  if (params.pageSize !== undefined) {
    search.append('pageSize', String(params.pageSize));
  }
  return apiGet<OutstandingReportEnvelope>(`/reports/outstanding?${search.toString()}`);
}

export interface ReportsOverviewEnvelope {
  data: {
    /** The visitAt-window aggregates (visit axis). */
    visitAxis: {
      visitCount: number;
      totalBilled: string;
      totalPaid: string;
      totalSettled: string;
      totalOutstanding: string;
    };
    /** The paidAt-window collections figure (payment axis) — never mixed. */
    paymentAxis: { totalCollected: string };
    operations: {
      /** Customers CREATED inside the visit window. */
      newCustomers: number;
      analyses: {
        distinctAnalyses: number;
        /** Matched line items (priced + unpriced). */
        itemsCount: number;
        /** Unpriced rows — counted, excluded from revenue (DR-53). */
        unpricedItems: number;
        /** Σ price over PRICED rows only. */
        revenueTotal: string;
        topAnalyses: AnalysisAggregateRow[];
      };
    };
    /** Open-balance total over ALL visits — hints why the window ≠ whole set. */
    wholeSet: { outstandingTotal: string };
  };
}

/** `GET /reports/overview` — the one-period operational overview (FR-UX-007). */
export function getReportsOverview(params: {
  visitFrom?: string;
  visitTo?: string;
  payFrom?: string;
  payTo?: string;
}): Promise<ReportsOverviewEnvelope> {
  const search = new URLSearchParams();
  if (params.visitFrom !== undefined) {
    search.append('visitFrom', params.visitFrom);
  }
  if (params.visitTo !== undefined) {
    search.append('visitTo', params.visitTo);
  }
  if (params.payFrom !== undefined) {
    search.append('payFrom', params.payFrom);
  }
  if (params.payTo !== undefined) {
    search.append('payTo', params.payTo);
  }
  const suffix = search.size > 0 ? `?${search.toString()}` : '';
  return apiGet<ReportsOverviewEnvelope>(`/reports/overview${suffix}`);
}

/** One per-analysis aggregate row (FR-UX-007 — top-analyses + report table). */
export interface AnalysisAggregateRow {
  name: string;
  /** Matched line-item rows for this analysis name. */
  count: number;
  pricedCount: number;
  /** Exact Σ price of the PRICED rows (unpriced excluded, never 0 — DR-53). */
  revenue: string;
}

export interface AnalysisAggregateTotals {
  distinctAnalyses: number;
  itemsCount: number;
  unpricedItems: number;
  revenueTotal: string;
}

/**
 * `GET /reports/analyses` — per-analysis aggregates in a visitAt window.
 * NOTE (the real fix): the backend nests the aggregates under `data` as
 * `{ rows, totals }` — reading `data` as the rows array crashed the tab with
 * «تعذر تحميل البيانات» while the server and the database were healthy.
 */
export interface AnalysesReportEnvelope {
  data: {
    rows: AnalysisAggregateRow[];
    totals: AnalysisAggregateTotals;
  };
}

/** `GET /reports/analyses` — per-analysis aggregates in a visitAt window. */
export function getAnalysesReport(params: { from?: string; to?: string }): Promise<AnalysesReportEnvelope> {
  const search = new URLSearchParams();
  if (params.from !== undefined) {
    search.append('from', params.from);
  }
  if (params.to !== undefined) {
    search.append('to', params.to);
  }
  const suffix = search.size > 0 ? `?${search.toString()}` : '';
  return apiGet<AnalysesReportEnvelope>(`/reports/analyses${suffix}`);
}

/** Re-exported so report pages can label methods from the same type. */
export type { PaymentMethodRecord };
