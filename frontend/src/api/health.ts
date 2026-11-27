import { apiGet } from './client';

/** Shape of `GET /api/v1/health` (backend health service, frozen contract). */
export interface HealthResponse {
  status: 'ok';
}

/**
 * Shape of `GET /api/v1/health/ready` (DR-40): liveness plus a truthful
 * database verdict. `database:"unknown"` = probe skipped (DB-free boot) or
 * guard-timeout — never pretending either way.
 */
export interface ReadinessResponse {
  status: 'ok' | 'degraded';
  backend: 'up';
  database: 'up' | 'down' | 'unknown';
}

/** Liveness probe (kept for backward-compatible consumers/monitoring). */
export function getHealth(): Promise<HealthResponse> {
  return apiGet<HealthResponse>('/health');
}

/**
 * Readiness probe used by the shell status indicator (A-13/DR-40): a single
 * call that answers both "is the backend up" and "is the database reachable",
 * replacing the previous liveness-only styling that could show "متصل" while
 * every data request failed.
 */
export function getReadiness(): Promise<ReadinessResponse> {
  return apiGet<ReadinessResponse>('/health/ready');
}
