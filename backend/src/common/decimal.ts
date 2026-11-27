import { Prisma } from '@prisma/client';

/**
 * Decimal & money handling (Phase 02 — TASK §4.4).
 *
 * Conventions (SRS §1.4, DECISIONS DR-11/DR-14):
 * - Money is stored as exact Decimal(12,2) and serialized over the API as
 *   fixed 2-decimal strings ("123.45"); floating-point arithmetic never
 *   touches money.
 * - IDs are BigInt in the schema and serialized as strings in JSON.
 * - No new dependency: the Decimal implementation is the one bundled with
 *   the generated Prisma client (`Prisma.Decimal`, decimal.js).
 */

/** Canonical money value inputs: schema-produced Decimals or string literals. */
export type MoneyLike = Prisma.Decimal | string;

/**
 * Strict user-supplied money string: optional leading minus, integer part,
 * and at most 2 fractional digits (the column scale). Anything else — commas,
 * exponents, whitespace, three-plus decimals (which would mean silent DB
 * rounding, prohibited by SRS FR-PAY-008) — is malformed money.
 */
const MONEY_STRING_PATTERN = /^-?\d+(\.\d{1,2})?$/;

/** Typed parse failure (Phase 03 maps it into the §1.4 error envelope). */
export class MoneyParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MoneyParseError';
  }
}

/**
 * Coerces a money-like value into an exact `Prisma.Decimal`.
 * Non-Decimal inputs must be strict numeric strings (see MONEY_STRING_PATTERN)
 * — anything else (numbers, objects, exponent/comma/over-scale strings) is
 * rejected with MoneyParseError so no silently-rounded or floating-point-
 * derived value can enter money math. Semantic bounds (positive/negative,
 * SRS maximum) are validated separately in the domain helpers.
 */
export function toDecimal(value: MoneyLike): Prisma.Decimal {
  if (value instanceof Prisma.Decimal) {
    return value;
  }
  if (typeof value !== 'string' || !MONEY_STRING_PATTERN.test(value)) {
    throw new MoneyParseError(`Malformed money value: ${typeof value === 'string' ? value : typeof value}`);
  }
  const parsed = new Prisma.Decimal(value);
  if (!parsed.isFinite()) {
    throw new MoneyParseError(`Money value is not finite: ${value}`);
  }
  return parsed;
}

/**
 * Exact money serialization per DR-14: a fixed 2-decimal string.
 * Stored Decimal(12,2) values round-trip unchanged; this never performs
 * floating-point arithmetic.
 */
export function toMoneyString(value: MoneyLike): string {
  return toDecimal(value).toFixed(2);
}

/** BigInt IDs serialize as strings in JSON (DR-11). */
export function idToString(id: bigint): string {
  return id.toString();
}
