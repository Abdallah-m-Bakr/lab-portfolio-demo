/**
 * System-wide live-validation rules (QA6 input-validation campaign, DR-71).
 *
 * ONE source of truth per rule, shared by every form. Each validator returns
 * an i18n message KEY (rendered through the standard `api.*`/`validation.*`
 * resources) or `undefined` when the value is acceptable. The BACKEND enforces
 * the same rules (see `backend/src/common/validation/egyptian-rules.ts`) —
 * the client checks are UX only, never the authority.
 *
 * Live-validation policy (operator brief):
 * - a rule that CANNOT become valid by continuing to type fires IMMEDIATELY
 *   (letters in a digit field, a wrong Egyptian prefix once 11 digits exist,
 *   an over-long value);
 * - "incomplete but on-track" values stay quiet until blur/submit (a phone
 *   with 5 digits so far, a money amount without decimals yet);
 * - blur and submit always run the FULL rule;
 * - errors clear the moment the value becomes valid.
 */

/** Exact 2-decimal money string check (DR-14 shape; no float anywhere). */
export const MONEY_PATTERN = /^\d+(?:\.\d{1,2})?$/;

/** Scales an exact money string to integer CENTS (DR-14 — no float math).
 * Throws on a malformed value: callers gate with MONEY_PATTERN first. */
export function moneyToScaledInt(raw: string): bigint {
  if (!MONEY_PATTERN.test(raw)) {
    throw new Error(`Malformed money: ${raw}`);
  }
  const [whole = '0', fraction = ''] = raw.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0').slice(0, 2));
}

/** Digit-string age (the wire contract: 1..3 digits, 0..150 semantics). */
const AGE_PATTERN = /^\d{1,3}$/;

/** Characters tolerated around Egyptian mobile digits (separators/markers). */
const PHONE_STRIP = /[\s\-().]/g;

/**
 * Normalizes an accepted phone shape to the local 11-digit form, or null.
 * Accepts `01012345678`, `0101 234 5678`, `0101-234-5678`, `(010) 1234 5678`,
 * `+20 101 234 5678`, `00201012345678`, `201012345678`.
 */
export function normalizeEgyptianMobile(raw: string): string | null {
  const stripped = raw.replace(PHONE_STRIP, '');
  const match = stripped.match(/^(?:\+?20|0020)?(0?1[0125]\d{8})$/);
  if (match === null || match[1] === undefined) {
    return null;
  }
  const local = match[1];
  return local.startsWith('0') ? local : `0${local}`;
}

const EGYPTIAN_PREFIXES = new Set(['010', '011', '012', '015']);

/**
 * Egyptian mobile phone. `strict=false` (while typing) only flags values that
 * can NEVER become valid: forbidden characters, a wrong prefix once ≥3 digits
 * are present, or more than 11 digits. Blur/submit call it with strict=true.
 */
export function validateEgyptianPhone(raw: string, strict: boolean): string | undefined {
  const value = raw.trim();
  if (value === '') {
    return 'api.PHONE_REQUIRED';
  }
  if (/[^0-9+()\-\s.]/.test(value)) {
    return 'validation.phoneInvalidChars';
  }
  const stripped = value.replace(PHONE_STRIP, '');
  // Drop the international markers (+ / 0020 / 20) FIRST — the length and
  // prefix judgments apply to the LOCAL number, not the raw paste shape.
  const withoutCountry = stripped.replace(/^\+/, '').replace(/^(?:0020|20)/, '');
  if (withoutCountry.length > 11) {
    return 'validation.phoneTooLong';
  }
  const localCandidate = withoutCountry.startsWith('0') ? withoutCountry : `0${withoutCountry}`;
  if (withoutCountry.length >= 3 && !EGYPTIAN_PREFIXES.has(localCandidate.slice(0, 3))) {
    return 'validation.phoneBadPrefix';
  }
  if (!strict) {
    return undefined; // incomplete-but-plausible: quiet until blur/submit
  }
  if (normalizeEgyptianMobile(value) === null) {
    return withoutCountry.length < 11 ? 'validation.phoneIncomplete' : 'validation.phoneInvalid';
  }
  return undefined;
}

/**
 * Person name (customer records). Immediate rules: no leading digit, at least
 * one letter once non-empty; an all-space value is the required error.
 */
export function validatePersonName(raw: string, required: boolean): string | undefined {
  const value = raw.trim();
  if (value === '') {
    return required ? 'api.NAME_REQUIRED' : undefined;
  }
  if (/^\d/.test(value)) {
    return 'validation.nameStartsDigit';
  }
  if (!/\p{L}/u.test(value)) {
    return 'validation.nameNeedsLetter';
  }
  return undefined;
}

/** Per-visit patient age: digits only (immediate), 0..150 (strict). */
export function validatePatientAge(raw: string, strict: boolean): string | undefined {
  const value = raw.trim();
  if (value === '') {
    return undefined; // optional field
  }
  if (!/^\d+$/.test(value)) {
    return 'api.PATIENT_AGE_INVALID';
  }
  if (!strict) {
    return undefined;
  }
  if (!AGE_PATTERN.test(value) || Number(value) > 150) {
    return 'api.PATIENT_AGE_INVALID';
  }
  return undefined;
}

/**
 * Age COMPONENT (years | months | days): digits only, 0..max. Immediate rules
 * fire on forbidden characters and on a value that can never fit the bound;
 * strict (blur/submit) additionally rejects a malformed/empty-but-typed
 * shape. Empty input is VALID here (an omitted part is zero) — the
 * all-parts-empty rule lives in the form, not the per-field validator.
 */
export function validateAgeComponent(
  raw: string,
  options: { max: number; strict: boolean },
): string | undefined {
  const value = raw.trim();
  if (value === '') {
    return undefined; // an omitted part is zero
  }
  if (!/^[0-9]+$/.test(value)) {
    return 'validation.ageComponentDigits';
  }
  if (Number(value) > options.max) {
    return 'validation.ageComponentMax';
  }
  return undefined;
}

/**
 * Money amount. Immediate: forbidden characters / negative. Strict: the full
 * 2-decimal shape, positivity, and (optionally) the outstanding ceiling.
 * `allowIncomplete` keeps mid-typing values ("12.", "12.0") quiet.
 */
export function validateMoneyAmount(
  raw: string,
  options: {
    strict: boolean;
    required?: boolean;
    positiveOnly?: boolean;
    maxScaled?: bigint;
    scaled?: (raw: string) => bigint;
  },
): string | undefined {
  const value = raw.trim();
  if (value === '') {
    return options.required ? 'api.REQUIRED' : undefined;
  }
  if (value.startsWith('-') || /[^0-9.]/.test(value)) {
    return 'validation.moneyInvalidChars';
  }
  const dots = value.split('.').length - 1;
  if (dots > 1 || !/^\d*\.?\d*$/.test(value)) {
    return 'validation.moneyInvalidChars';
  }
  if (options.strict) {
    if (!MONEY_PATTERN.test(value)) {
      return 'validation.moneyInvalid';
    }
    if (options.scaled !== undefined) {
      const scaled = options.scaled(value);
      if (options.positiveOnly && scaled <= 0n) {
        return 'api.PAYMENT_AMOUNT_NOT_POSITIVE';
      }
      if (options.maxScaled !== undefined && scaled > options.maxScaled) {
        return 'api.PAYMENT_EXCEEDS_BALANCE';
      }
    }
  } else if (value.endsWith('.') || /\.\d$/.test(value)) {
    return undefined; // "12." / "12.0" — still typing
  }
  return undefined;
}

/** Free-text note (settlement note): only a length guard. */
export function validateNoteLength(raw: string, max = 255): string | undefined {
  return raw.trim().length > max ? 'validation.noteTooLong' : undefined;
}

/** Payment-method display name: required, 1..64. */
export function validateMethodName(raw: string, strict: boolean): string | undefined {
  const value = raw.trim();
  if (value === '') {
    return strict ? 'payments.dialog.nameRequired' : undefined;
  }
  if (value.length > 64) {
    return 'payments.dialog.nameLength';
  }
  return undefined;
}
