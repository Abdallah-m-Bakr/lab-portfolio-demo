/**
 * Money presentation utilities (SRS §1.4 / DECISIONS DR-01/DR-14/DR-16).
 *
 * Rules baked in here:
 * - Money arrives from the API as exact strings ("450", "450.5", "450.00") —
 *   it is NEVER turned into float arithmetic in the frontend; this module
 *   only formats for display.
 * - Display always shows 2 decimals with locale thousands separators.
 * - Digits are always Western (`latn`) in both languages (DR-16).
 * - The single display currency EGP gets its label from the i18n resources
 *   (Arabic "جنيه مصري", English "EGP") — the label is rendered by callers
 *   next to the number, NOT inside the numeric string (DR-01).
 */

export type FormatLanguage = 'ar' | 'en';

const NUMBER_FORMAT_LOCALES: Record<FormatLanguage, string> = {
  ar: 'ar-EG-u-nu-latn',
  en: 'en-GB',
};

/** Accepted money shape: `-?\d+(.\d+)?` — scientific notation is rejected. */
const MONEY_STRING_PATTERN = /^-?\d+(?:\.\d+)?$/;

export type MoneyInput = string | number;

function normalizeMoneyInput(amount: MoneyInput): string {
  if (typeof amount === 'number') {
    if (!Number.isFinite(amount)) {
      throw new Error(`Non-finite money value: ${amount}`);
    }
    return amount.toString();
  }
  const trimmed = amount.trim();
  if (!MONEY_STRING_PATTERN.test(trimmed)) {
    throw new Error(`Malformed money value: ${amount}`);
  }
  return trimmed;
}

/**
 * Formats a money value with `latn` digits, exactly 2 decimals and locale
 * grouping. Throws on malformed input — figures must never be silently
 * mangled in the UI. (API money is a bounded exact Decimal(12,2) string, so
 * the float conversion here cannot widen precision beyond display use.)
 */
export function formatMoney(amount: MoneyInput, language: FormatLanguage): string {
  const exactDecimal = normalizeMoneyInput(amount);
  const formatter = new Intl.NumberFormat(NUMBER_FORMAT_LOCALES[language], {
    numberingSystem: 'latn',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return formatter.format(Number.parseFloat(exactDecimal));
}
