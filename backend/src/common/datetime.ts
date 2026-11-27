/**
 * Date-range instant utilities (Phase 02 — TASK §4.6) implementing the SRS
 * §1.4 normative range semantics:
 *
 * - Date-range filters are **inclusive on both ends**: the client converts two
 *   local calendar dates into absolute instants `[from = 00:00:00.000 (local),
 *   to = 23:59:59.999999 (local)]` (DECISIONS DR-08) and the server accepts
 *   **absolute ISO-8601 instants**, validates presence **in pairs** (both
 *   dates or neither), validates `from ≤ to`, and applies
 *   `timestamp >= from AND timestamp <= to`.
 * - All timestamps are stored UTC (`timestamptz`); instants cross timezones
 *   unchanged.
 *
 * Precision note (recorded, not hidden): JavaScript `Date` carries
 * millisecond precision while `timestamptz(6)` carries microseconds, so the
 * inclusive upper bound 23:59:59.999999 (local) is represented through the
 * equivalent exclusive bound "next local day 00:00:00.000" (`localDayBounds`
 * exposes both). For microsecond-precision values the two forms select the
 * exact same set of rows; `repositories`/Phase 03 may use either form.
 * DST-transition days are handled by anchoring the bounds to real instants
 * (start/end computed against the actual local calendar day).
 */

export interface DateRange {
  /** Inclusive lower bound (absolute instant). */
  from: Date;
  /** Inclusive upper bound as submitted (absolute instant). */
  to: Date;
}

export type ResolvedDateRange =
  | { ok: true; range: DateRange | undefined }
  | {
      ok: false;
      /** Stable codes for the §1.4 envelope (never a silent empty result). */
      code: 'DATE_RANGE_INCOMPLETE' | 'DATE_RANGE_INVALID_INSTANT' | 'DATE_RANGE_ORDER';
    };

/**
 * Strict absolute ISO-8601 instant parsing (SRS §1.4). Accepts
 * `YYYY-MM-DDTHH:mm:ss(.ffffff)?(Z|±HH:MM)` — a timezone is required so a
 * bare calendar date cannot be silently reinterpreted in the wrong zone.
 * Date-only strings are rejected (they are not instants).
 */
export function parseInstantStrict(value: string | Date): Date | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.test(value)) {
    return null;
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function isBlank(value: string | null | undefined): boolean {
  return value === undefined || value === null || value.trim().length === 0;
}

/**
 * Validates and normalizes an optional date-range pair per SRS §1.4:
 * both-or-neither, strict instant parsing, `from ≤ to`. When no bound is
 * supplied the filter is absent (`range: undefined`) — callers must NOT
 * interpret a missing pair as "everything filtered out".
 */
export function resolveDateRange(from?: string | null, to?: string | null): ResolvedDateRange {
  const hasFrom = !isBlank(from);
  const hasTo = !isBlank(to);
  if (hasFrom !== hasTo) {
    return { ok: false, code: 'DATE_RANGE_INCOMPLETE' };
  }
  if (!hasFrom || !hasTo || from === undefined || from === null || to === undefined || to === null) {
    return { ok: true, range: undefined };
  }

  const fromInstant = parseInstantStrict(from);
  const toInstant = parseInstantStrict(to);
  if (fromInstant === null || toInstant === null) {
    return { ok: false, code: 'DATE_RANGE_INVALID_INSTANT' };
  }
  if (fromInstant.getTime() > toInstant.getTime()) {
    return { ok: false, code: 'DATE_RANGE_ORDER' };
  }
  return { ok: true, range: { from: fromInstant, to: toInstant } };
}

export interface LocalDayBounds {
  /** Local 00:00:00.000 of the calendar day (inclusive lower bound). */
  start: Date;
  /** Local 23:59:59.999 of the calendar day (the last ms representable in JS). */
  end: Date;
  /** Local 00:00:00.000 of the NEXT day — use with a strict `lt` comparison for
   * the exact microsecond-inclusive upper bound (equivalent to `<= 23:59:59.999999`). */
  endExclusive: Date;
}

/**
 * Builds the local calendar-day instant bounds for a `YYYY-MM-DD` date in the
 * runtime timezone (the operator machine's local zone, SRS §1.4/DR-08).
 * Calendar rollovers (e.g. "2026-02-30") are rejected — never silently
 * normalized. Returns `null` for invalid input.
 */
export function localDayBounds(dateStr: string): LocalDayBounds | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return null;
  }
  const year = Number(dateStr.slice(0, 4));
  const month = Number(dateStr.slice(5, 7));
  const day = Number(dateStr.slice(8, 10));
  const start = new Date(year, month - 1, day, 0, 0, 0, 0);
  // Rollover guard: a nonexistent calendar date (Feb 30) would shift fields.
  if (
    start.getFullYear() !== year ||
    start.getMonth() !== month - 1 ||
    start.getDate() !== day ||
    Number.isNaN(start.getTime())
  ) {
    return null;
  }
  const endExclusive = new Date(year, month - 1, day + 1, 0, 0, 0, 0);
  const end = new Date(endExclusive.getTime() - 1);
  return { start, end, endExclusive };
}

/**
 * JS Dates carry milliseconds while `timestamptz(6)` carries microseconds, and
 * the API treats upper bounds as INCLUSIVE instants (SRS §1.4). A strict
 * `<= to` comparison would silently DROP sub-millisecond rows that share the
 * boundary millisecond (e.g. a payment at 23:59:59.999500 local would fail
 * `<= 23:59:59.999` after JS truncation) — the exact failure SRS
 * FR-SEARCH-003 mandates tests for.
 *
 * Contract (uniform for every filtered upper bound): `[from, truncMs(to) + 1ms)`
 * — inclusive enough to include every row within the boundary millisecond
 * (covering the canonical DR-08 day-end `…23:59:59.999999` exactly), exclusive
 * from the next millisecond on. Used by the query layer to convert a
 * client-supplied inclusive instant into the repositories' `*ToExclusive`
 * parameter.
 */
export function upperBoundToExclusive(to: Date): Date {
  const truncated = Math.trunc(to.getTime());
  return new Date(truncated + 1);
}
