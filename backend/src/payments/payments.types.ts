import type { Prisma } from '@prisma/client';
import type { PaymentRecord } from './payments.repository';
import { toMoneyString } from '../common/decimal';

/**
 * Payment response contracts (SRS §1.4 / DR-14): ids serialize as strings,
 * money as exact 2-decimal strings, timestamps as ISO-8601 instants.
 * Mutation responses carry the FRESH visit totals recomputed from persisted
 * rows (FR-PAY-001 "response updates visit totals") — never client-derived.
 */

export interface VisitTotals {
  visitTotal: string;
  paid: string;
  outstanding: string;
}

export interface PaymentMutationResponse extends PaymentRecord {
  visitTotals: VisitTotals;
}

export interface PaymentMutationDataEnvelope {
  data: PaymentMutationResponse;
}

/** Mixed-payment submission response (completion DR-68): every created row in
 * submission order + fresh visit totals. `submissionId` is null for keyless
 * submissions; replays of a keyed submission return the ORIGINAL rows with
 * this same shape. */
export interface PaymentSubmissionDataEnvelope {
  data: {
    submissionId: string | null;
    payments: Array<Omit<PaymentMutationResponse, 'visitTotals'>>;
    visitTotals: VisitTotals;
  };
}

export function toPaymentResponse(input: {
  row: {
    id: bigint;
    visitId: bigint;
    amount: Prisma.Decimal;
    paidAt: Date;
    createdAt: Date;
    updatedAt: Date;
  };
  methodCode: string;
  methodName: string;
  visitTotals: VisitTotals;
}): PaymentMutationResponse {
  return {
    id: input.row.id.toString(),
    visitId: input.row.visitId.toString(),
    amount: toMoneyString(input.row.amount),
    paidAt: input.row.paidAt,
    methodCode: input.methodCode,
    methodName: input.methodName,
    createdAt: input.row.createdAt,
    updatedAt: input.row.updatedAt,
    visitTotals: input.visitTotals,
  };
}

/** One submission row WITHOUT the visit-totals duplication (the mixed
 * envelope carries totals once at the top level — DR-68). */
export function toSubmissionPaymentRow(input: {
  row: {
    id: bigint;
    visitId: bigint;
    amount: Prisma.Decimal;
    paidAt: Date;
    createdAt: Date;
    updatedAt: Date;
  };
  methodCode: string;
  methodName: string;
}): Omit<PaymentMutationResponse, 'visitTotals'> {
  return {
    id: input.row.id.toString(),
    visitId: input.row.visitId.toString(),
    amount: toMoneyString(input.row.amount),
    paidAt: input.row.paidAt,
    methodCode: input.methodCode,
    methodName: input.methodName,
    createdAt: input.row.createdAt,
    updatedAt: input.row.updatedAt,
  };
}
