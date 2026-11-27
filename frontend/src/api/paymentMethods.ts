import { apiGet, apiSend } from './client';

/**
 * Payment-methods API (Phase 06 — FR-PAY-003 / DR-07 rev): the
 * operator-extensible reference set. The UI renders `name` labels and only
 * ever SUBMITS the stable `code` (DR-28) — never free text on a payment row.
 */
export interface PaymentMethodRecord {
  id: string;
  code: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentMethodListEnvelope {
  data: PaymentMethodRecord[];
}

export function listPaymentMethods(): Promise<PaymentMethodListEnvelope> {
  return apiGet<PaymentMethodListEnvelope>('/payment-methods');
}

export function createPaymentMethod(name: string): Promise<{ data: PaymentMethodRecord }> {
  return apiSend<{ data: PaymentMethodRecord }>('/payment-methods', 'POST', { name });
}
