/**
 * Pagination utilities (Phase 02 — TASK §4.6) implementing the SRS §1.4
 * pagination convention and FR-SEARCH-006/NFR-SEC-006 bounded loading:
 *
 * - `page ≥ 1` (default 1) and `pageSize` in 1..100 (default 20).
 * - `pageSize > 100` **clamps to 100** rather than erroring; sub-minimum or
 *   malformed values fall back to safe defaults (never crash — NFR-REL-001).
 * - Responses use the stable meta envelope
 *   `{ page, pageSize, total, totalPages }`.
 *
 * Phase 02 owns the pure helpers; Phase 03 wires them into the DTO layer
 * (query-string coercion) and the response envelope.
 */

export interface PaginationInput {
  page?: number | string | null;
  pageSize?: number | string | null;
}

export interface Pagination {
  page: number;
  pageSize: number;
  /** Prisma `skip` (rows before this page). */
  skip: number;
  /** Prisma `take` (rows on this page). */
  take: number;
}

const DEFAULT_PAGE = 1;
const DEFAULT_PAGE_SIZE = 20;
const MIN_PAGE = 1;
const MIN_PAGE_SIZE = 1;
const MAX_PAGE_SIZE = 100;
/**
 * Hard ceiling for `page` hostile probes: `skip = (page-1)*pageSize` must stay
 * representable for Prisma (a `1e21` page would otherwise overflow into a 500).
 * Generous well beyond any real dataset page; only reachable by adversarial input.
 */
const MAX_PAGE = 1_000_000;

function coerceInt(value: number | string | null | undefined): number | null {
  if (value === undefined || value === null) {
    return null;
  }
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) {
    return null;
  }
  return Math.trunc(parsed);
}

function clamp(value: number, min: number, max: number, fallback: number): number {
  if (Number.isNaN(value)) return fallback;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/**
 * Normalizes any (possibly hostile) pagination input into safe, bounded
 * values. Missing/invalid fields fall back to the §1.4 defaults; out-of-range
 * values clamp into the documented bounds.
 */
export function normalizePagination(input: PaginationInput | undefined): Pagination {
  const safeInput = input ?? {};
  const page = clamp(coerceInt(safeInput.page) ?? DEFAULT_PAGE, MIN_PAGE, MAX_PAGE, DEFAULT_PAGE);
  const pageSize = clamp(
    coerceInt(safeInput.pageSize) ?? DEFAULT_PAGE_SIZE,
    MIN_PAGE_SIZE,
    MAX_PAGE_SIZE,
    DEFAULT_PAGE_SIZE,
  );
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}

export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/** DTO-free paged result (Phase 03 maps it onto the §1.4 `{ data, meta }` envelope). */
export interface PagedResult<Row> {
  rows: Row[];
  meta: PageMeta;
}

/** Stable §1.4 meta block (totalPages is never below 1 so empty pages stay navigable). */
export function buildPageMeta(total: number, pagination: Pick<Pagination, 'page' | 'pageSize'>): PageMeta {
  const safeTotal = Number.isFinite(total) ? Math.max(0, Math.trunc(total)) : 0;
  const totalPages = Math.max(1, Math.ceil(safeTotal / pagination.pageSize));
  return {
    page: pagination.page,
    pageSize: pagination.pageSize,
    total: safeTotal,
    totalPages,
  };
}
