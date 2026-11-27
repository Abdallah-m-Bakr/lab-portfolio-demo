import { apiGet } from './client';
import { dashboardQueryParams, type DashboardWindows } from '../lib/dashboard-windows';

/**
 * Dashboard API (Phase 05, DR-36..DR-38). The frontend OWNS the windows —
 * they are computed from the browser's local calendar (DR-08) and sent as
 * strict instants; the response figures are exact strings for money (DR-14)
 * and plain numbers for counts, with `days` aligned 1:1 to the sent windows.
 */

export interface DashboardOverview {
  customersTotal: number;
  visitsToday: number;
  analysesCount: number;
  /** Exact money string (DR-14), e.g. "190.00". */
  collectedToday: string;
  collectedInRange: string;
  outstandingTotal: string;
  /** Visit counts, index i = the i-th submitted chart window. */
  days: number[];
}

/** Shape of `GET /api/v1/dashboard`. */
export interface DashboardEnvelope {
  data: DashboardOverview;
}

/** Fetches the KPI aggregate for the given (client-computed) windows. */
export function getDashboardOverview(windows: DashboardWindows): Promise<DashboardEnvelope> {
  return apiGet<DashboardEnvelope>(`/dashboard?${dashboardQueryParams(windows).toString()}`);
}
