/**
 * Shared period helpers (export wave): the quick-preset windows that
 * PeriodPicker renders are ALSO the vocabulary of export titles — a snapshot
 * taken at click time names the preset it matches (or the explicit from/to
 * pair). The builders live here so the picker and the export titles can never
 * drift apart; windows are LOCAL-calendar values (DR-08), same as the picker.
 */

import type { DateRangeValue } from '../components/DateRangeField';
import { formatDate } from './date';
import type { FormatLanguage } from './money';

export type PresetKey = 'today' | 'last7' | 'thisMonth' | 'thisYear';

/** `YYYY-MM-DD` for a local date (native date-input format). */
export function formatNativeDate(date: Date): string {
  const year = date.getFullYear().toFixed(0).padStart(4, '0');
  const month = (date.getMonth() + 1).toFixed(0).padStart(2, '0');
  const day = date.getDate().toFixed(0).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function dayOffset(base: Date, days: number): Date {
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
}

export function todayRange(now: Date = new Date()): DateRangeValue {
  const today = formatNativeDate(now);
  return { from: today, to: today };
}

export function last7Range(now: Date = new Date()): DateRangeValue {
  return { from: formatNativeDate(dayOffset(now, -6)), to: formatNativeDate(now) };
}

export function thisMonthRange(now: Date = new Date()): DateRangeValue {
  return {
    from: formatNativeDate(new Date(now.getFullYear(), now.getMonth(), 1)),
    to: formatNativeDate(new Date(now.getFullYear(), now.getMonth() + 1, 0)),
  };
}

export function thisYearRange(now: Date = new Date()): DateRangeValue {
  return {
    from: formatNativeDate(new Date(now.getFullYear(), 0, 1)),
    to: formatNativeDate(new Date(now.getFullYear(), 11, 31)),
  };
}

/**
 * The key of the quick preset whose window EXACTLY equals `range` at
 * `now` — null for a custom pair, an empty range, or a stale preset window
 * (e.g. "today" kept alive across midnight). Export titles use this to name
 * the chosen preset honestly instead of inventing one.
 */
export function detectPresetKey(range: DateRangeValue, now: Date = new Date()): PresetKey | null {
  const windows: Array<[PresetKey, DateRangeValue]> = [
    ['today', todayRange(now)],
    ['last7', last7Range(now)],
    ['thisMonth', thisMonthRange(now)],
    ['thisYear', thisYearRange(now)],
  ];
  for (const [key, window] of windows) {
    if (range.from === window.from && range.to === window.to) {
      return key;
    }
  }
  return null;
}

/**
 * Localized display form of a native `YYYY-MM-DD` day (export titles/meta).
 * Parsed at local NOON so the calendar day survives any UTC offset — a bare
 * date-only string would land on UTC midnight and shift a day west of GMT.
 */
export function formatNativeDay(nativeDate: string, language: FormatLanguage): string {
  const [year, month, day] = nativeDate.split('-').map((part) => Number.parseInt(part, 10));
  if (year === undefined || month === undefined || day === undefined) {
    return nativeDate;
  }
  return formatDate(new Date(year, month - 1, day, 12, 0, 0), language);
}
