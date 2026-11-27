import { apiGet, apiSend } from './client';

/**
 * Customers API (Phase 05 — FR-CUST-001..009). All request bodies go out as
 * plain JSON matching the backend DTOs; instants arrive serialized as ISO
 * strings and ID values as strings (DR-11).
 */

/** DTO-free customer record (backend customers.repository). */
export interface CustomerRecord {
  id: string;
  name: string;
  phone: string;
  createdAt: string;
  updatedAt: string;
}

/** Stable pagination meta envelope (SRS §1.4). */
export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/**
 * Post-save advisory from the backend (FR-CUST-005, DR-03): save succeeds and
 * the server attaches duplicate-phone hints as warnings, never a rejection.
 */
export interface CustomerWarning {
  code: string;
  messageKey: string;
  existingCustomers?: Array<{ id: string; name: string }>;
}

export interface CustomerListEnvelope {
  data: CustomerRecord[];
  meta: PageMeta;
}

export interface CustomerEnvelope {
  data: CustomerRecord;
  /** Present only when the server has something to advise after the save. */
  warnings?: CustomerWarning[];
}

export interface CustomerListParams {
  q?: string;
  page?: number;
  pageSize?: number;
}

export interface CreateCustomerInput {
  name: string;
  phone: string;
}

export type UpdateCustomerInput = Partial<CreateCustomerInput>;

/** `GET /customers` — name OR phone case-insensitive contains (FR-CUST-006). */
export function listCustomers(params: CustomerListParams = {}): Promise<CustomerListEnvelope> {
  const search = new URLSearchParams();
  if (params.q !== undefined && params.q !== '') {
    search.append('q', params.q);
  }
  if (params.page !== undefined) {
    search.append('page', String(params.page));
  }
  if (params.pageSize !== undefined) {
    search.append('pageSize', String(params.pageSize));
  }
  const suffix = search.size > 0 ? `?${search.toString()}` : '';
  return apiGet<CustomerListEnvelope>(`/customers${suffix}`);
}

/** `POST /customers` */
export function createCustomer(input: CreateCustomerInput): Promise<CustomerEnvelope> {
  return apiSend<CustomerEnvelope>('/customers', 'POST', input);
}

/** `GET /customers/:id` */
export function getCustomer(id: string): Promise<CustomerEnvelope> {
  return apiGet<CustomerEnvelope>(`/customers/${encodeURIComponent(id)}`);
}

/** `PATCH /customers/:id` — send only the edited fields (no full-resend). */
export function updateCustomer(id: string, input: UpdateCustomerInput): Promise<CustomerEnvelope> {
  return apiSend<CustomerEnvelope>(`/customers/${encodeURIComponent(id)}`, 'PATCH', input);
}

/** `DELETE /customers/:id` — 204 on success; 409 `RELATED_RECORDS_EXIST` otherwise. */
export async function deleteCustomer(id: string): Promise<void> {
  await apiSend<unknown>(`/customers/${encodeURIComponent(id)}`, 'DELETE');
}
