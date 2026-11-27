import { Prisma } from '@prisma/client';
import { toDecimal, type MoneyLike } from '../common/decimal';

/**
 * Pure financial-domain calculations (Phase 02 — TASK §4.6; wave round).
 *
 * No I/O, no Prisma queries, no HTTP coupling — these are the exact-arithmetic
 * rules the Phase 03 services and the Phase 02 repositories both consume:
 * - `visitTotal = manualTotal ?? Σ priced items` (wave: manual total is the
 *   authoritative approved total, DR-52); a visit whose items are not all
 *   priced and has no manual total keeps a PARTIAL Σ (unpriced items are
 *   never silently treated as 0 — DR-53) and stays `unresolved`;
 * - `paid        = Σ payment amounts`                (SRS FR-PAY-007)
 * - `settled     = Σ adjustment amounts`             (wave DR-52)
 * - `outstanding = visitTotal − paid − settled`      (SRS FR-VISIT-006 + wave)
 * - payment/adjustment balance rule: `amount > 0` and
 *   `occupied(including the new/edited row) ≤ visitTotal` (FR-PAY-008/009,
 *   DECISIONS DR-05 — extends to every financial edit) where occupied counts
 *   BOTH payments and settlements (wave DR-52).
 *
 * All arithmetic uses `Prisma.Decimal` (exact decimal) — never JavaScript
 * numbers (the "0.1 + 0.2" trap is covered by unit tests).
 */

/** SRS §1.4: maximum single money value is 999,999,999.99. */
export const MAX_SINGLE_MONEY = new Prisma.Decimal('999999999.99');

/** Wave: reasonable patient-age recording window for a visit. */
export const MIN_PATIENT_AGE = 0;
export const MAX_PATIENT_AGE = 150;

/** Minimal structural shapes (schema-derived columns only; DTO-free). */
export interface PricedRow {
  /** Nullable per the wave (FR-UX-002): unpriced rows are excluded from Σ. */
  price: MoneyLike | null;
}

export interface PaidRow {
  amount: MoneyLike;
}

/** Wave DR-52: the visit's own money figure comes from two possible sources. */
export type VisitTotalSource = 'manual' | 'items';
export type VisitTotalState = 'complete' | 'partial';

/** Σ of line-item prices — a visit with zero items totals 0.00; unpriced
 * items are EXCLUDED (never treated as 0, DR-53). */
export function visitTotal(items: readonly PricedRow[]): Prisma.Decimal {
  return items.reduce(
    (sum, item) => (item.price === null ? sum : sum.plus(toDecimal(item.price))),
    new Prisma.Decimal(0),
  );
}

/** Wave DR-53: how many of the visit's items have a usable price at all. */
export function pricedItemCount(items: readonly PricedRow[]): number {
  return items.filter((item) => item.price !== null).length;
}

/**
 * Wave DR-52: the visit's authoritative total. `manualTotal` (the
 * operator-approved figure) wins; otherwise the Σ of priced items, which is
 * only a COMPLETE total when every item carries a price. `itemsTotal` and
 * `pricedCount` always describe the priced rows, whatever the source.
 */
export function resolveVisitTotal(params: {
  items: readonly PricedRow[];
  manualTotal: MoneyLike | null;
  manualTotalIsSet: boolean;
}): {
  total: Prisma.Decimal;
  itemsTotal: Prisma.Decimal;
  pricedCount: number;
  totalSource: VisitTotalSource;
  totalState: VisitTotalState;
} {
  const itemsTotal = visitTotal(params.items);
  const pricedCount = pricedItemCount(params.items);
  if (params.manualTotalIsSet) {
    return {
      total: toDecimal(params.manualTotal === null ? '0' : params.manualTotal),
      itemsTotal,
      pricedCount,
      totalSource: 'manual',
      totalState: 'complete',
    };
  }
  const allPriced = params.items.length > 0 ? pricedCount === params.items.length : true;
  return {
    total: itemsTotal,
    itemsTotal,
    pricedCount,
    totalSource: 'items',
    totalState: allPriced ? 'complete' : 'partial',
  };
}

/** Σ of payment amounts — a visit with zero payments has paid 0.00. */
export function paidSum(payments: readonly PaidRow[]): Prisma.Decimal {
  return payments.reduce((sum, payment) => sum.plus(toDecimal(payment.amount)), new Prisma.Decimal(0));
}

/** `outstanding = visitTotal − paid` (exact; may be negative only while an overpayment is being detected). */
export function outstanding(total: MoneyLike, paid: MoneyLike): Prisma.Decimal {
  return toDecimal(total).minus(toDecimal(paid));
}

/** Overpayment detector (FR-PAY-008; DR-05): `paid > total`. */
export function isOverpaid(total: MoneyLike, paid: MoneyLike): boolean {
  return toDecimal(paid).greaterThan(toDecimal(total));
}

export type PaymentBalanceOk = {
  ok: true;
  /** The largest amount that would keep Σ payments ≤ visit total (≥ 0). */
  maxAllowed: Prisma.Decimal;
};

export type PaymentBalanceViolation = {
  ok: false;
  code: 'PAYMENT_AMOUNT_NOT_POSITIVE' | 'PAYMENT_EXCEEDS_BALANCE';
  /** The largest acceptable amount (0 when the balance is already exhausted). */
  maxAllowed: Prisma.Decimal;
};

export type AdjustmentBalanceViolation = {
  ok: false;
  code: 'ADJUSTMENT_AMOUNT_NOT_POSITIVE' | 'ADJUSTMENT_EXCEEDS_BALANCE';
  maxAllowed: Prisma.Decimal;
};

/**
 * Payment balance rule (FR-PAY-008/009, DR-05) — pure re-validation used
 * inside payment transactions; wave DR-52: settlements occupy the visit
 * total too, so `paidExcluding + amount ≤ visitTotal − settled`:
 * - `amount > 0` (zero/negative → PAYMENT_AMOUNT_NOT_POSITIVE, never clamped)
 * - exceeding → PAYMENT_EXCEEDS_BALANCE with the exact allowed maximum
 *   (no silent rounding or clamping).
 * `paidExcluding` is Σ of the visit's other payments (for creates: all of
 * them; for edits: all except the edited row).
 */
export function checkPaymentBalance(params: {
  visitTotal: MoneyLike | Prisma.Decimal;
  paidExcluding: MoneyLike | Prisma.Decimal;
  /** Σ of the visit's settlements (VisitAdjustment) — optional (0 default). */
  settledExcluding?: MoneyLike | Prisma.Decimal;
  amount: MoneyLike | Prisma.Decimal;
}): PaymentBalanceOk | PaymentBalanceViolation {
  const total = toDecimal(params.visitTotal).minus(
    params.settledExcluding === undefined ? new Prisma.Decimal(0) : toDecimal(params.settledExcluding),
  );
  const paid = toDecimal(params.paidExcluding);
  // The codes are constrained per caller below; the shared helper is a pure
  // arithmetic kernel (cast documents the narrowed contract, safe by design).
  return checkAllocationBalance({
    visitTotal: total,
    occupiedExcluding: paid,
    amount: params.amount,
    notPositiveCode: 'PAYMENT_AMOUNT_NOT_POSITIVE',
    exceedsCode: 'PAYMENT_EXCEEDS_BALANCE',
  }) as PaymentBalanceOk | PaymentBalanceViolation;
}

/**
 * Wave DR-52: the settlement (outstanding reduction) rule — `amount > 0` and
 * `settled(within) + amount ≤ visitTotal − paid`, i.e. a settlement can never
 * make the visit negative (paid already occupies the balance).
 */
export function checkAdjustmentBalance(params: {
  visitTotal: MoneyLike | Prisma.Decimal;
  paid: MoneyLike | Prisma.Decimal;
  /** Σ of the visit's OTHER adjustments (creates: all; edits: all but one). */
  settledExcluding: MoneyLike | Prisma.Decimal;
  amount: MoneyLike | Prisma.Decimal;
}): PaymentBalanceOk | AdjustmentBalanceViolation {
  const total = toDecimal(params.visitTotal).minus(toDecimal(params.paid));
  const settled = toDecimal(params.settledExcluding);
  // Same narrowed-contract cast as checkPaymentBalance (codes fixed per caller).
  return checkAllocationBalance({
    visitTotal: total,
    occupiedExcluding: settled,
    amount: params.amount,
    notPositiveCode: 'ADJUSTMENT_AMOUNT_NOT_POSITIVE',
    exceedsCode: 'ADJUSTMENT_EXCEEDS_BALANCE',
  }) as PaymentBalanceOk | AdjustmentBalanceViolation;
}

interface AllocationCodes {
  notPositiveCode: 'PAYMENT_AMOUNT_NOT_POSITIVE' | 'ADJUSTMENT_AMOUNT_NOT_POSITIVE';
  exceedsCode: 'PAYMENT_EXCEEDS_BALANCE' | 'ADJUSTMENT_EXCEEDS_BALANCE';
}

type AllocationViolation = PaymentBalanceViolation | AdjustmentBalanceViolation;

function checkAllocationBalance(
  params: {
    visitTotal: MoneyLike | Prisma.Decimal;
    occupiedExcluding: MoneyLike | Prisma.Decimal;
    amount: MoneyLike | Prisma.Decimal;
  } & AllocationCodes,
): PaymentBalanceOk | AllocationViolation {
  const total = toDecimal(params.visitTotal);
  const occupied = toDecimal(params.occupiedExcluding);
  const amount = toDecimal(params.amount);
  const rawMaxAllowed = total.minus(occupied);
  const maxAllowed = rawMaxAllowed.isNegative() ? new Prisma.Decimal(0) : rawMaxAllowed;

  if (!amount.greaterThan(new Prisma.Decimal(0))) {
    return { ok: false, code: params.notPositiveCode, maxAllowed };
  }
  if (occupied.plus(amount).greaterThan(total)) {
    return { ok: false, code: params.exceedsCode, maxAllowed };
  }
  return { ok: true, maxAllowed };
}

export type MoneyBoundViolation =
  'MONEY_MALFORMED' | 'MONEY_NEGATIVE' | 'MONEY_NOT_POSITIVE' | 'MONEY_EXCEEDS_MAX';

/**
 * Line-item price bound check (SRS §1.4 / DR-06): `0 ≤ price ≤ max`.
 * Zero is legitimate (complimentary analysis); negatives and values above the
 * SRS single-money maximum are rejected — never clamped.
 */
export function validateLineItemPrice(value: MoneyLike): MoneyBoundViolation | null {
  let price: Prisma.Decimal;
  try {
    price = toDecimal(value);
  } catch {
    return 'MONEY_MALFORMED';
  }
  if (price.isNegative()) return 'MONEY_NEGATIVE';
  if (price.greaterThan(MAX_SINGLE_MONEY)) return 'MONEY_EXCEEDS_MAX';
  return null;
}

/**
 * Wave DR-52: manual visit-total bound check — same 0..max window as item
 * prices (a zero manual total is a legitimate complimentary-visit approval).
 */
export function validateManualTotal(value: MoneyLike): MoneyBoundViolation | null {
  return validateLineItemPrice(value);
}

/**
 * Payment amount bound check (SRS FR-PAY-008 / DR-06): `0 < amount ≤ max`.
 * Zero is NOT positive here (decimal.js `isPositive` treats zero as positive,
 * so the strict `> 0` bound uses `greaterThan`).
 */
export function validatePaymentAmount(value: MoneyLike): MoneyBoundViolation | null {
  let amount: Prisma.Decimal;
  try {
    amount = toDecimal(value);
  } catch {
    return 'MONEY_MALFORMED';
  }
  if (!amount.greaterThan(new Prisma.Decimal(0))) return 'MONEY_NOT_POSITIVE';
  if (amount.greaterThan(MAX_SINGLE_MONEY)) return 'MONEY_EXCEEDS_MAX';
  return null;
}
