import { apiGet, apiSend } from './client';
import type { PageMeta } from './customers';

/**
 * Payments API (Phase 06 — FR-PAY-001..009): money travels as exact 2-decimal
 * DR-14 strings; the frontend NEVER recomputes financial figures — mutation
 * responses carry the fresh server-derived visit totals, and totals updates
 * happen by refetching the visit aggregate/client-side cache invalidation.
 */

export interface PaymentMutationTotals {
  visitTotal: string;
  totalSource: 'manual' | 'items';
  totalState: 'complete' | 'partial';
  paid: string;
  settled: string;
  outstanding: string;
}

export interface PaymentRecord {
  id: string;
  visitId: string;
  amount: string;
  paidAt: string;
  methodCode: string;
  methodName: string;
  createdAt: string;
  updatedAt: string;
  visitTotals: PaymentMutationTotals;
}

export interface PaymentMutationEnvelope {
  data: PaymentRecord;
}

/** Mixed-payment submission response (completion DR-68): the created rows in
 * submission order + fresh visit totals (`submissionId` null when keyless). */
export interface PaymentSubmissionEnvelope {
  data: {
    submissionId: string | null;
    payments: Array<Omit<PaymentRecord, 'visitTotals'>>;
    visitTotals: PaymentMutationTotals;
  };
}

export interface PaymentWithVisitContextRecord {
  id: string;
  visitId: string;
  amount: string;
  paidAt: string;
  methodCode: string;
  methodName: string;
  customerName: string;
  customerPhone: string;
}

export interface PaymentRangeEnvelope {
  data: PaymentWithVisitContextRecord[];
  meta: PageMeta;
}

/** One mixed-payment portion (completion DR-68): a positive amount on a real
 * method; Σ portions must equal the transaction `amount` EXACTLY. */
export interface PaymentSplitInput {
  amount: string;
  methodCode: string;
  /** Optional ISO instant; omitted → server `now()`. */
  paidAt?: string;
}

export interface RecordPaymentInput {
  /** Exact 2-decimal money string (never a float). Single path = the payment
   * amount; mixed path = the TRANSACTION TOTAL (Σ splits must equal it). */
  amount: string;
  /** Stable method code (DR-28) — single-method path. FORBIDDEN with `splits`. */
  methodCode?: string;
  /** Mixed path (completion DR-68): 1..10 method portions. */
  splits?: PaymentSplitInput[];
  /** Optional ISO instant; omitted → server `now()`. */
  paidAt?: string;
  /** Completion DR-69: idempotency key — a retried submission with the same
   * key replays the ORIGINAL result (never a second charge). */
  clientRequestId?: string;
}

export interface UpdatePaymentInput {
  amount?: string;
  methodCode?: string;
  paidAt?: string;
}

/** `POST /visits/:visitId/payments` (transactional create with the DR-05 rule;
 * single OR mixed submission — completion DR-68/DR-69). */
export function recordPayment(
  visitId: string,
  input: RecordPaymentInput,
): Promise<PaymentMutationEnvelope | PaymentSubmissionEnvelope> {
  return apiSend<PaymentMutationEnvelope | PaymentSubmissionEnvelope>(
    `/visits/${encodeURIComponent(visitId)}/payments`,
    'POST',
    input,
  );
}

/** `GET /visits/:visitId/payments` (FR-PAY-004, newest first). */
export function listVisitPayments(visitId: string): Promise<{ data: PaymentRecord[] }> {
  return apiGet<{ data: PaymentRecord[] }>(`/visits/${encodeURIComponent(visitId)}/payments`);
}

/** `GET /payments?from&to&page&pageSize` (FR-SEARCH-004 — collections rows). */
export function listPaymentsRange(params: {
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}): Promise<PaymentRangeEnvelope> {
  const search = new URLSearchParams();
  if (params.from !== undefined) {
    search.append('from', params.from);
  }
  if (params.to !== undefined) {
    search.append('to', params.to);
  }
  if (params.page !== undefined) {
    search.append('page', String(params.page));
  }
  if (params.pageSize !== undefined) {
    search.append('pageSize', String(params.pageSize));
  }
  return apiGet<PaymentRangeEnvelope>(`/payments?${search.toString()}`);
}

/** `PATCH /payments/:id` (FR-PAY-005 — confirm-gated by the caller). */
export function updatePayment(id: string, input: UpdatePaymentInput): Promise<PaymentMutationEnvelope> {
  return apiSend<PaymentMutationEnvelope>(`/payments/${encodeURIComponent(id)}`, 'PATCH', input);
}

/** `DELETE /payments/:id` (FR-PAY-006 — confirm-gated by the caller). */
export function deletePayment(id: string): Promise<void> {
  return apiSend<void>(`/payments/${encodeURIComponent(id)}`, 'DELETE');
}
