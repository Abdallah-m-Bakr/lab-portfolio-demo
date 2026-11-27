/**
 * Dashboard window builder (Phase 05 — DR-37/DR-38).
 *
 * The dashboard's whole contract is built around the CLIENT'S LOCAL calendar
 * (SRS §1.4 / DR-08): the frontend computes exact day-start instants in the
 * browser's timezone and sends them as strict absolute ISO-8601 strings; the
 * server never truncates by offset, so DST-transition days need no
 * approximation (each day is its own [start, nextStart) window).
 *
 * Figure-window rules (DR-37):
 * - "today" visits = visitAt in [local today start, local tomorrow start);
 * - analyses window = the LAST 30 local days ([today − 29 day starts,
 *   local tomorrow start), i.e. today inclusive;
 * - collected today = paidAt in [local today start, local tomorrow start);
 * - collected in range = paidAt over the same 30-day window.
 */

export interface LocalDayWindow {
  /** Day-start instant as an absolute ISO-8601 string (with timezone). */
  start: string;
  /** Exclusive end instant of this chart day. */
  endExclusive: string;
}

export interface DashboardWindows {
  /** Seven windows oldest → newest; day i is [days[i].start, days[i].endExclusive). */
  readonly days: readonly LocalDayWindow[];
  /** Six figure windows; keys mirror the backend DTO field names (DR-38). */
  readonly visitFrom: string;
  readonly visitToExclusive: string;
  readonly analysesFrom: string;
  readonly analysesToExclusive: string;
  readonly collectedTodayFrom: string;
  readonly collectedTodayToExclusive: string;
  readonly collectedFrom: string;
  readonly collectedToExclusive: string;
  readonly daysEndExclusive: string;
}

function isoInstant(instant: Date): string {
  return instant.toISOString();
}

/** Local wall-clock day start for an instant (no timezone transfer). */
function localDayStart(instant: Date): Date {
  return new Date(instant.getFullYear(), instant.getMonth(), instant.getDate(), 0, 0, 0, 0);
}

/** Next local wall-clock day start (calendar arithmetic is DST-safe). */
function nextLocalDayStart(dayStart: Date): Date {
  return new Date(dayStart.getFullYear(), dayStart.getMonth(), dayStart.getDate() + 1, 0, 0, 0, 0);
}

/**
 * The `dayCount` local day windows ending with today: window i =
 * [localStart(day_i), localStart(day_{i+1})), oldest first. The constructor
 * uses calendar-day arithmetic (not ms addition), so DST transitions keep
 * each day's window exactly its local wall-clock start → start (DR-38).
 */
export function localDayWindowsEndingToday(
  now: Date,
  dayCount: number,
): Array<{ start: Date; endExclusive: Date }> {
  const windows: Array<{ start: Date; endExclusive: Date }> = [];
  for (let offset = dayCount - 1; offset >= 0; offset -= 1) {
    const start = localDayStart(
      new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset, 0, 0, 0, 0),
    );
    windows.push({ start, endExclusive: nextLocalDayStart(start) });
  }
  return windows;
}

/**
 * Builds every dashboard window from the client's local calendar. `now`
 * defaults to the real clock; tests pass a fixed instant instead.
 */
export function buildDashboardWindows(now: Date = new Date()): DashboardWindows {
  const chartDays = localDayWindowsEndingToday(now, 7);
  const firstChartDay = chartDays[0];
  if (firstChartDay === undefined) {
    throw new Error('dashboard windows require seven day entries');
  }
  const lastChartDay = chartDays[chartDays.length - 1];
  if (lastChartDay === undefined) {
    throw new Error('dashboard windows require seven day entries');
  }

  // The 30-day window shares its exclusive end with "today" and starts at
  // the day-start of (today − 29 local days).
  const analysesFrom = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29, 0, 0, 0, 0);

  return {
    days: chartDays.map((day) => ({
      start: isoInstant(day.start),
      endExclusive: isoInstant(day.endExclusive),
    })),
    visitFrom: isoInstant(lastChartDay.start),
    visitToExclusive: isoInstant(lastChartDay.endExclusive),
    analysesFrom: isoInstant(analysesFrom),
    analysesToExclusive: isoInstant(lastChartDay.endExclusive),
    collectedTodayFrom: isoInstant(lastChartDay.start),
    collectedTodayToExclusive: isoInstant(lastChartDay.endExclusive),
    collectedFrom: isoInstant(analysesFrom),
    collectedToExclusive: isoInstant(lastChartDay.endExclusive),
    daysEndExclusive: isoInstant(lastChartDay.endExclusive),
  };
}

/** Flattens the windows into the exact dashboard query string (DR-38). */
export function dashboardQueryParams(windows: DashboardWindows): URLSearchParams {
  const params = new URLSearchParams();
  for (const day of windows.days) {
    params.append('days', day.start);
  }
  params.append('daysEndExclusive', windows.daysEndExclusive);
  params.append('visitFrom', windows.visitFrom);
  params.append('visitToExclusive', windows.visitToExclusive);
  params.append('analysesFrom', windows.analysesFrom);
  params.append('analysesToExclusive', windows.analysesToExclusive);
  params.append('collectedTodayFrom', windows.collectedTodayFrom);
  params.append('collectedTodayToExclusive', windows.collectedTodayToExclusive);
  params.append('collectedFrom', windows.collectedFrom);
  params.append('collectedToExclusive', windows.collectedToExclusive);
  return params;
}
