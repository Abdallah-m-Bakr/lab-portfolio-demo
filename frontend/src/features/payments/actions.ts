import type { QueryClient } from '@tanstack/react-query';
import {
  recordPayment as createPaymentApi,
  deletePayment as deletePaymentApi,
  updatePayment as editPaymentApi,
  type RecordPaymentInput,
} from '../../api/payments';

/**
 * Payment mutation actions (Phase 06): every mutation is followed by
 * invalidation of the visit aggregate (server-derived totals — FR-PAY-007),
 * the visits list/dashboard aggregates and both report pages, so no screen
 * shows a stale figure after a payment change (A-06 evidence path).
 */
export type { RecordPaymentInput as PaymentSubmitInput };

export async function createPayment(
  queryClient: QueryClient,
  visitId: string,
  input: RecordPaymentInput,
): Promise<void> {
  await createPaymentApi(visitId, input);
  await invalidateFinanceCaches(queryClient, visitId);
}

export async function editPayment(
  queryClient: QueryClient,
  paymentId: string,
  visitId: string,
  input: RecordPaymentInput,
): Promise<void> {
  await editPaymentApi(paymentId, {
    amount: input.amount,
    methodCode: input.methodCode,
    paidAt: input.paidAt,
  });
  await invalidateFinanceCaches(queryClient, visitId);
}

export async function confirmPaymentDelete(
  queryClient: QueryClient,
  paymentId: string,
  visitId: string,
): Promise<void> {
  await deletePaymentApi(paymentId);
  await invalidateFinanceCaches(queryClient, visitId);
}

async function invalidateFinanceCaches(queryClient: QueryClient, visitId: string): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['visit-detail', visitId] }),
    queryClient.invalidateQueries({ queryKey: ['visits-list'] }),
    queryClient.invalidateQueries({ queryKey: ['visits', 'recent'] }),
    queryClient.invalidateQueries({ queryKey: ['customer-visits'] }),
    queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
    queryClient.invalidateQueries({ queryKey: ['reports'] }),
  ]);
}
