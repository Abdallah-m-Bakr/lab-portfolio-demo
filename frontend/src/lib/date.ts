/**
 * Date presentation utilities (DESIGN_SYSTEM §4, DR-08/DR-20 context).
 *
 * Backend instants are ISO-8601 UTC (`timestamptz`); display formats per the
 * active locale — ALWAYS with the weekday name beside the date and a 12-hour
 * clock with a visible period marker (ar `ص`/`م`, en `AM`/`PM`):
 * - Arabic: `ar-EG` with the Gregorian calendar and Latin (`latn`) digits for
 *   data clarity (same DR-16 rule as money).
 * - English: `en-GB` day-first styles.
 * Everything is formatted in the BROWSER'S LOCAL timezone (the same zone the
 * filter builders in this module use), so labels can never disagree with the
 * values operators filter by — no stored value is ever touched by this module.
 */
import type { FormatLanguage } from './money';

const DATE_LOCALES: Record<FormatLanguage, string> = {
  ar: 'ar-EG-u-nu-latn',
  en: 'en-GB',
};

function parseInstant(input: string | Date): Date {
  const instant = input instanceof Date ? input : new Date(input);
  const time = instant.getTime();
  if (!Number.isFinite(time)) {
    throw new Error(`Malformed instant: ${String(input)}`);
  }
  return instant;
}

interface InstantParts {
  weekday: string;
  day: string;
  month: string;
  year: string;
  hour: string;
  minute: string;
  period: string;
}

/**
 * Splits an instant into display parts IN THE BROWSER'S LOCAL timezone (the
 * same zone `toIsoDayStart`/`toIsoDayEnd` use to build filters), so a label
 * can never disagree with the values the operators filter by.
 */
function partsOf(instant: Date, language: FormatLanguage, withTime: boolean): InstantParts {
  const formatter = new Intl.DateTimeFormat(DATE_LOCALES[language], {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'long',
    ...(withTime ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h12' } : {}),
  });
  const parts = formatter.formatToParts(instant);
  const value = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '';
  return {
    weekday: value('weekday'),
    day: value('day'),
    month: value('month'),
    year: value('year'),
    hour: value('hour'),
    minute: value('minute'),
    period: value('dayPeriod'),
  };
}

const DAY_SEPARATOR: Record<FormatLanguage, string> = { ar: '، ', en: ', ' };

/** Day name + day-first numeric date, e.g. ar `الأحد، 18/10/2026` — tables/lists. */
export function formatDate(input: string | Date, language: FormatLanguage): string {
  const parts = partsOf(parseInstant(input), language, false);
  return `${parts.weekday}${DAY_SEPARATOR[language]}${parts.day}/${parts.month}/${parts.year}`;
}

/**
 * Day-first date + 12-HOUR time with a visible period marker — ar `ص`/`م`,
 * en `AM`/`PM` (uppercased for clarity). Example ar: `الأحد، 18/10/2026، 12:30 ص`.
 */
export function formatDateTime(input: string | Date, language: FormatLanguage): string {
  const parts = partsOf(parseInstant(input), language, true);
  const period = language === 'en' ? parts.period.toUpperCase() : parts.period;
  return `${parts.weekday}${DAY_SEPARATOR[language]}${parts.day}/${parts.month}/${parts.year}${DAY_SEPARATOR[language]}${parts.hour}:${parts.minute} ${period}`;
}

/** `YYYY-MM-DD` native-date-input value for an instant, in **local** time. */
export function toNativeDateValue(input: string | Date): string {
  const instant = parseInstant(input);
  const year = instant.getFullYear().toFixed(0).padStart(4, '0');
  const month = (instant.getMonth() + 1).toFixed(0).padStart(2, '0');
  const day = instant.getDate().toFixed(0).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

const NATIVE_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const NATIVE_DATETIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/** Local wall-clock `YYYY-MM-DDTHH:mm` input value for an instant. */
export function toNativeDateTimeValue(input: string | Date): string {
  const instant = parseInstant(input);
  const date = new Date(
    instant.getFullYear(),
    instant.getMonth(),
    instant.getDate(),
    instant.getHours(),
    instant.getMinutes(),
    0,
    0,
  );
  const minutes = date.getMinutes().toFixed(0).padStart(2, '0');
  return `${toNativeDateValue(date)}T${date.getHours().toFixed(0).padStart(2, '0')}:${minutes}`;
}

/**
 * ISO day-start instant for a native `YYYY-MM-DD` value interpreted in the
 * BROWSER'S LOCAL calendar (DR-08) — the currency rules (SRS §1.4) resolve at
 * the client, so "start of day" is the local midnight wall clock.
 */
export function toIsoDayStart(nativeDate: string): string {
  if (!NATIVE_DATE_PATTERN.test(nativeDate)) {
    throw new Error(`Malformed native date: ${nativeDate}`);
  }
  const [year, month, day] = nativeDate.split('-').map(Number) as [number, number, number];
  if ([year, month, day].some((part) => !Number.isFinite(part))) {
    throw new Error(`Malformed native date: ${nativeDate}`);
  }
  return new Date(year, month - 1, day, 0, 0, 0, 0).toISOString();
}

/** ISO end-of-local-day instant for a native date value (INCLUSIVE end). */
export function toIsoDayEnd(nativeDate: string): string {
  if (!NATIVE_DATE_PATTERN.test(nativeDate)) {
    throw new Error(`Malformed native date: ${nativeDate}`);
  }
  const [year, month, day] = nativeDate.split('-').map(Number) as [number, number, number];
  if ([year, month, day].some((part) => !Number.isFinite(part))) {
    throw new Error(`Malformed native date: ${nativeDate}`);
  }
  return new Date(year, month - 1, day, 23, 59, 59, 999).toISOString();
}

/** ISO instant from a `YYYY-MM-DDTHH:mm` datetime-local value, LOCAL time. */
export function toIsoInstantFromLocal(nativeDateTime: string): string {
  if (!NATIVE_DATETIME_PATTERN.test(nativeDateTime)) {
    throw new Error(`Malformed native datetime: ${nativeDateTime}`);
  }
  const [datePart, timePart] = nativeDateTime.split('T') as [string, string];
  const [year, month, day] = datePart.split('-').map(Number) as [number, number, number];
  const [hour, minute] = timePart.split(':').map(Number) as [number, number];
  if ([year, month, day, hour, minute].some((part) => !Number.isFinite(part))) {
    throw new Error(`Malformed native datetime: ${nativeDateTime}`);
  }
  return new Date(year, month - 1, day, hour, minute, 0, 0).toISOString();
}
