import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { toDecimal, toMoneyString, type MoneyLike } from '../common/decimal';
import { DomainRuleError } from '../domain/errors';
import { checkPaymentBalance, paidSum, resolveVisitTotal } from '../domain/financial';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Payment transaction toolkit (Phase 02 — TASK §4.7).
 *
 * Implements the ARCHITECTURE §7 transaction boundary for payment
 * create/edit/delete: inside one interactive transaction the toolkit
 *
 * 1. **locks the visit row** (`SELECT … FOR UPDATE` through Prisma's
 *    parameterized `$queryRaw` — never string-concatenated input, NFR-SEC-002)
 *    so concurrent submitters serialize on the visit's payment aggregate;
 * 2. **re-reads the persisted rows inside the transaction** (Σ line items,
 *    Σ payments — never trusting any caller-supplied total, FR-REPORT-007);
 * 3. **re-validates the balance rule** via the pure domain helper
 *    (`amount > 0` and `Σ payments ≤ visit total`, FR-PAY-008/009 / DR-05)
 *    throwing a typed `DomainRuleError` with stable codes;
 * 4. only then writes the row.
 *
 * Phase 03 services consume this toolkit from their HTTP layer; here its
 * invariants are proven against the real integration DB (including the
 * concurrent double-submission probe).
 */

export type TxClient = Prisma.TransactionClient;

export interface VisitFinancialState {
  visitId: bigint;
  /** Σ priced line-item amounts (exact, unpriced rows excluded — DR-53). */
  itemsTotal: Prisma.Decimal;
  /** 'complete' when every item has a price or a manual total is approved. */
  totalState: 'complete' | 'partial';
  /** Authoritative total = manualTotal ?? itemsTotal (DR-52). */
  total: Prisma.Decimal;
  manualTotal: Prisma.Decimal | null;
  /** Σ payment amounts (exact). */
  paid: Prisma.Decimal;
  /** Σ settlement amounts (exact, wave DR-52). */
  settled: Prisma.Decimal;
  lineItemCount: number;
  paymentCount: number;
  adjustmentCount: number;
}

/** Locks the visit row for the duration of the transaction (write serialization anchor). */
export async function lockVisitForPayment(tx: TxClient, visitId: bigint): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "Visit" WHERE "id" = ${visitId} FOR UPDATE`;
}

/**
 * Re-reads the visit's financial state from persisted rows *inside the
 * transaction*. Returns `null` when the visit does not exist. One batched
 * round-trip; totals are derived through the pure domain helpers only.
 */
export async function readVisitFinancialStateInTx(
  tx: TxClient,
  visitId: bigint,
): Promise<VisitFinancialState | null> {
  const [visitRow, itemsAggregate, paymentsAggregate, adjustmentsAggregate] = await Promise.all([
    tx.visit.findUnique({ where: { id: visitId }, select: { manualTotal: true } }),
    tx.analysisLineItem.findMany({ where: { visitId }, select: { price: true } }),
    tx.payment.aggregate({ where: { visitId }, _sum: { amount: true }, _count: true }),
    tx.visitAdjustment.aggregate({ where: { visitId }, _sum: { amount: true }, _count: true }),
  ]);
  if (visitRow === null) {
    return null;
  }
  const resolved = resolveVisitTotal({
    items: itemsAggregate.map((item) => ({ price: item.price })),
    manualTotal: visitRow.manualTotal,
    manualTotalIsSet: visitRow.manualTotal !== null,
  });
  const paid = paidSum(
    paymentsAggregate._sum.amount === null ? [] : [{ amount: paymentsAggregate._sum.amount }],
  );
  const settled = paidSum(
    adjustmentsAggregate._sum.amount === null ? [] : [{ amount: adjustmentsAggregate._sum.amount }],
  );
  return {
    visitId,
    itemsTotal: resolved.itemsTotal,
    totalState: resolved.totalState,
    total: resolved.total,
    manualTotal: visitRow.manualTotal,
    paid,
    settled,
    lineItemCount: itemsAggregate.length,
    paymentCount: paymentsAggregate._count,
    adjustmentCount: adjustmentsAggregate._count,
  };
}

/**
 * Re-validates the payment balance rule inside the transaction and throws a
 * typed `DomainRuleError` on violation. `excludePaymentId` excludes the row
 * being edited from the sibling sum (FR-PAY-005 edit path). Wave DR-52:
 * settlements occupy the total too (`paid + amount ≤ total − settled`).
 *
 * @returns the exact maximum amount still allowed (for Phase 03 messages).
 */
export async function enforcePaymentBalanceInTx(
  tx: TxClient,
  visitId: bigint,
  amount: MoneyLike,
  options?: { excludePaymentId?: bigint },
): Promise<Prisma.Decimal> {
  const state = await readVisitFinancialStateInTx(tx, visitId);
  if (state === null) {
    throw new DomainRuleError('VISIT_NOT_FOUND', { visitId: visitId.toString() });
  }
  // Wave DR-53: while the visit's total is unresolved (unpriced items AND no
  // approved manual total), NO paymentcreate/edit is accepted — the "paid"
  // sum of a not-yet-decided visit is meaningless (422, nothing written).
  // Deletes do NOT pass here: removing money can never violate the balance.
  if (state.totalState === 'partial') {
    throw new DomainRuleError('VISIT_TOTAL_UNRESOLVED', { visitId: visitId.toString() });
  }
  let paidExcluding = state.paid;
  if (options?.excludePaymentId !== undefined) {
    const excluded = await tx.payment.findUnique({
      where: { id: options.excludePaymentId },
      select: { amount: true },
    });
    if (excluded !== null) {
      paidExcluding = paidExcluding.minus(excluded.amount);
    }
  }
  const check = checkPaymentBalance({
    visitTotal: state.total,
    paidExcluding,
    settledExcluding: state.settled,
    amount,
  });
  if (!check.ok) {
    throw new DomainRuleError(check.code, { maxAllowed: toMoneyString(check.maxAllowed) });
  }
  return check.maxAllowed;
}

export interface ValidatedPaymentCreateParams {
  visitId: bigint;
  amount: MoneyLike;
  methodId: bigint;
  paidAt: Date;
}

/** Validated create (FR-PAY-001/008/009 groundwork): one transaction, lock → re-read → validate → write. */
export async function runValidatedPaymentCreate(
  prisma: PrismaService,
  params: ValidatedPaymentCreateParams,
): Promise<Prisma.PaymentGetPayload<Record<string, never>>> {
  const amount = toDecimal(params.amount);
  return prisma.$transaction(async (tx) => {
    await lockVisitForPayment(tx, params.visitId);
    await enforcePaymentBalanceInTx(tx, params.visitId, amount);
    return tx.payment.create({
      data: { visitId: params.visitId, amount, methodId: params.methodId, paidAt: params.paidAt },
    });
  });
}

/** One portion of a payment submission (single = one portion; mixed = 1..10). */
export interface PaymentPortionParams {
  amount: MoneyLike;
  methodId: bigint;
  paidAt: Date;
}

export interface ValidatedPaymentSubmissionParams {
  visitId: bigint;
  /** Present ⇒ a PaymentSubmission ledger row is written and every created
   * payment links to it (DR-69 replay anchor). Absent ⇒ legacy keyless write. */
  clientRequestId?: string;
  portions: PaymentPortionParams[];
}

export type PaymentSubmissionOutcome =
  | { replayed: false; submissionId: bigint | null; rows: Prisma.PaymentGetPayload<Record<string, never>>[] }
  | { replayed: true };

/**
 * Validated submission create (completion DR-68/DR-69): one transaction,
 * lock visit → balance-check the TOTAL (Σ portions ≤ total − settled, the
 * same kernel as the single path) → optional submission ledger row → write
 * every portion. ALL rows commit or NONE does. A concurrent duplicate loses
 * the P2002 unique race on `PaymentSubmission.clientRequestId` and reports
 * `replayed` so the caller returns the ORIGINAL submission.
 */
export async function runValidatedPaymentSubmission(
  prisma: PrismaService,
  params: ValidatedPaymentSubmissionParams,
): Promise<PaymentSubmissionOutcome> {
  const portions = params.portions.map((portion) => ({
    ...portion,
    amountDecimal: toDecimal(portion.amount),
  }));
  const total = portions.reduce((sum, portion) => sum.plus(portion.amountDecimal), new Prisma.Decimal(0));

  return prisma.$transaction(async (tx) => {
    await lockVisitForPayment(tx, params.visitId);

    // The idempotency row is written BEFORE the balance check: a concurrent
    // duplicate loses the P2002 unique race right here and replays the
    // winner, instead of failing the balance rule on money the winner
    // already consumed. If the balance check below fails, THIS whole
    // transaction rolls back — the key is NOT consumed by a failed attempt.
    let submissionId: bigint | null = null;
    if (params.clientRequestId !== undefined) {
      try {
        const submission = await tx.paymentSubmission.create({
          data: {
            clientRequestId: params.clientRequestId,
            visitId: params.visitId,
            portionCount: portions.length,
          },
        });
        submissionId = submission.id;
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          // Concurrent duplicate: the FIRST submission with this key won.
          return { replayed: true };
        }
        throw error;
      }
    }

    await enforcePaymentBalanceInTx(tx, params.visitId, total);

    const rows: Prisma.PaymentGetPayload<Record<string, never>>[] = [];
    for (const portion of portions) {
      rows.push(
        await tx.payment.create({
          data: {
            visitId: params.visitId,
            amount: portion.amountDecimal,
            methodId: portion.methodId,
            paidAt: portion.paidAt,
            ...(submissionId === null ? {} : { submissionId }),
          },
        }),
      );
    }
    return { replayed: false, submissionId, rows };
  });
}

export interface ValidatedPaymentEditParams {
  paymentId: bigint;
  /** Omitted fields stay unchanged (FR-PAY-005 partial edit). */
  newAmount?: MoneyLike;
  newPaidAt?: Date;
  newMethodId?: bigint;
}

/** Validated edit: one transaction; balance rule re-checked against persisted siblings. */
export async function runValidatedPaymentEdit(prisma: PrismaService, params: ValidatedPaymentEditParams) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.payment.findUnique({
      where: { id: params.paymentId },
      select: { id: true, visitId: true, amount: true, paidAt: true, methodId: true },
    });
    if (existing === null) {
      throw new DomainRuleError('PAYMENT_NOT_FOUND', { paymentId: params.paymentId.toString() });
    }
    await lockVisitForPayment(tx, existing.visitId);
    const amount = params.newAmount === undefined ? existing.amount : toDecimal(params.newAmount);
    await enforcePaymentBalanceInTx(tx, existing.visitId, amount, { excludePaymentId: existing.id });
    return tx.payment.update({
      where: { id: existing.id },
      data: {
        amount,
        ...(params.newPaidAt === undefined ? {} : { paidAt: params.newPaidAt }),
        ...(params.newMethodId === undefined ? {} : { methodId: params.newMethodId }),
      },
    });
  });
}

/** Validated delete (FR-PAY-006 groundwork): deleting a payment only lowers `paid`; totals recompute from rows. */
export async function runValidatedPaymentDelete(
  prisma: PrismaService,
  paymentId: bigint,
): Promise<VisitFinancialState> {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.payment.findUnique({ where: { id: paymentId }, select: { visitId: true } });
    if (existing === null) {
      throw new DomainRuleError('PAYMENT_NOT_FOUND', { paymentId: paymentId.toString() });
    }
    await lockVisitForPayment(tx, existing.visitId);
    await tx.payment.delete({ where: { id: paymentId } });
    const state = await readVisitFinancialStateInTx(tx, existing.visitId);
    if (state === null) {
      throw new DomainRuleError('VISIT_NOT_FOUND', { visitId: existing.visitId.toString() });
    }
    return state;
  });
}

@Injectable()
export class PaymentTransactions {
  constructor(private readonly prisma: PrismaService) {}

  create(params: ValidatedPaymentCreateParams): Promise<Prisma.PaymentGetPayload<Record<string, never>>> {
    return runValidatedPaymentCreate(this.prisma, params);
  }

  submission(params: ValidatedPaymentSubmissionParams): Promise<PaymentSubmissionOutcome> {
    return runValidatedPaymentSubmission(this.prisma, params);
  }

  edit(params: ValidatedPaymentEditParams): Promise<Prisma.PaymentGetPayload<Record<string, never>>> {
    return runValidatedPaymentEdit(this.prisma, params);
  }

  delete(paymentId: bigint): Promise<VisitFinancialState> {
    return runValidatedPaymentDelete(this.prisma, paymentId);
  }
}
