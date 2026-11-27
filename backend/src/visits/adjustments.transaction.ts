import { toDecimal, toMoneyString, type MoneyLike } from '../common/decimal';
import { DomainRuleError } from '../domain/errors';
import { checkAdjustmentBalance, validateLineItemPrice } from '../domain/financial';
import {
  lockVisitForPayment,
  readVisitFinancialStateInTx,
  type TxClient,
  type VisitFinancialState,
} from '../payments/payments.transaction';
import type { PrismaService } from '../prisma/prisma.service';

/**
 * Settlement (VisitAdjustment) transaction toolkit — wave DR-52.
 *
 * Mirrors the Phase 02 payment toolkit exactly (ARCHITECTURE §7 boundary):
 * 1. locks the visit row (`SELECT … FOR UPDATE`, parameterized raw SQL —
 *    NFR-SEC-002);
 * 2. re-reads the persisted financial state inside the transaction (never
 *    trusting caller-supplied totals, FR-REPORT-007);
 * 3. re-validates `amount > 0` and `settled(within) + amount ≤ total − paid`
 *    through the pure domain helper (ADJUSTMENT_AMOUNT_NOT_POSITIVE /
 *    ADJUSTMENT_EXCEEDS_BALANCE carry the exact allowed maximum);
 * 4. only then writes the row. Deleting simply lowers `settled`, and the
 *    recomputed state is returned so the service can reply with fresh totals.
 *
 * A settlement is NEVER a Payment row: it never touches the collections
 * (paidAt) axis, and the restrict-first visit delete counts it.
 */

export interface ValidatedAdjustmentCreateParams {
  visitId: bigint;
  amount: MoneyLike;
  note: string | null;
}

/** Validated create: one transaction, lock → re-read → validate → write. */
export async function runValidatedAdjustmentCreate(
  prisma: PrismaService,
  params: ValidatedAdjustmentCreateParams,
): Promise<VisitFinancialState> {
  // Shape/bounds only (0 passes here on purpose) — the not-positive rule is
  // the ALLOCATION rule below, so it reports ADJUSTMENT_AMOUNT_NOT_POSITIVE
  // (never the payment-specific MONEY_NOT_POSITIVE code).
  const boundViolation = validateLineItemPrice(params.amount);
  if (boundViolation !== null) {
    throw new DomainRuleError(boundViolation, { field: 'amount' });
  }
  const amount = toDecimal(params.amount);
  return prisma.$transaction(async (tx) => {
    await lockVisitForPayment(tx, params.visitId);
    const state = await readVisitFinancialStateInTx(tx, params.visitId);
    if (state === null) {
      throw new DomainRuleError('VISIT_NOT_FOUND', { visitId: params.visitId.toString() });
    }
    const check = checkAdjustmentBalance({
      visitTotal: state.total,
      paid: state.paid,
      settledExcluding: state.settled,
      amount,
    });
    if (!check.ok) {
      throw new DomainRuleError(check.code, { maxAllowed: toMoneyString(check.maxAllowed) });
    }
    await tx.visitAdjustment.create({
      data: { visitId: params.visitId, amount, note: params.note },
    });
    return recomputeAfter(tx, params.visitId);
  });
}

/**
 * Validated delete: only the visit's OWN adjustment row is addressable (a
 * mismatched visitId never finds the row); the visit row is locked first;
 * totals recompute from persisted rows.
 */
export async function runValidatedAdjustmentDelete(
  prisma: PrismaService,
  visitId: bigint,
  adjustmentId: bigint,
): Promise<VisitFinancialState> {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.visitAdjustment.findFirst({
      where: { id: adjustmentId, visitId },
      select: { id: true },
    });
    if (existing === null) {
      throw new DomainRuleError('VISIT_NOT_FOUND', {
        visitId: visitId.toString(),
        adjustmentId: adjustmentId.toString(),
      });
    }
    await lockVisitForPayment(tx, visitId);
    await tx.visitAdjustment.delete({ where: { id: existing.id } });
    return recomputeAfter(tx, visitId);
  });
}

async function recomputeAfter(tx: TxClient, visitId: bigint): Promise<VisitFinancialState> {
  const state = await readVisitFinancialStateInTx(tx, visitId);
  if (state === null) {
    throw new DomainRuleError('VISIT_NOT_FOUND', { visitId: visitId.toString() });
  }
  return state;
}

export type AdjustmentSnapshot = Pick<
  VisitFinancialState,
  'total' | 'paid' | 'settled' | 'totalState' | 'adjustmentCount'
>;

export function snapshotOf(state: VisitFinancialState): AdjustmentSnapshot {
  return {
    total: state.total,
    paid: state.paid,
    settled: state.settled,
    totalState: state.totalState,
    adjustmentCount: state.adjustmentCount,
  };
}
