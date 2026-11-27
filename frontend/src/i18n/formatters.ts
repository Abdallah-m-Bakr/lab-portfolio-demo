/**
 * Locale-bound formatting facade (TASK §4.3, DESIGN_SYSTEM §4).
 *
 * Wraps the pure `lib/money`/`lib/date` utilities with the active i18n
 * language so components keep one call shape. Money always uses `latn` digits
 * with 2 decimals (DR-16); dates carry the weekday name and a 12-hour clock
 * (ص/م in Arabic, AM/PM in English) per the unified display rule.
 */
import { formatDate as formatDateRaw, formatDateTime as formatDateTimeRaw } from '../lib/date';
import { formatMoney as formatMoneyRaw, type FormatLanguage } from '../lib/money';
import type { Language } from './index';

function languageOf(language: Language | undefined): FormatLanguage {
  return language === 'en' ? 'en' : 'ar';
}

/** Money: 2 decimals, `latn` digits, locale grouping. Currency label is NOT
 * included — render the `currency.label` resource next to it (DR-01). */
export function formatMoney(amount: string | number, language?: Language): string {
  return formatMoneyRaw(amount, languageOf(language));
}

/** Weekday name + day-first numeric date (tables/lists). */
export function formatDate(input: string | Date, language?: Language): string {
  return formatDateRaw(input, languageOf(language));
}

/** Weekday + date + 12-hour time with ص/م (ar) or AM/PM (en). */
export function formatDateTime(input: string | Date, language?: Language): string {
  return formatDateTimeRaw(input, languageOf(language));
}
