import { CustomerRecord } from './customers.repository';

/**
 * Customer response contracts (SRS §1.4): ids serialize as strings (DR-11),
 * timestamps as ISO-8601 instants, money as exact 2-decimal strings (DR-14).
 * `warnings` (FR-CUST-005) is a non-blocking duplicate-hint array listing the
 * matching customers; it is present only when a match exists.
 */

export interface CustomerResponse {
  id: string;
  name: string;
  phone: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface CustomerFinancialSummary {
  visitCount: number;
  totalBilled: string;
  totalPaid: string;
  totalOutstanding: string;
}

export interface CustomerDetailResponse extends CustomerResponse {
  summary: CustomerFinancialSummary;
}

export interface CustomerWarning {
  code: 'DUPLICATE_PHONE';
  messageKey: 'DUPLICATE_PHONE';
  /** Matching customers (id + name only — no extra PII is duplicated). */
  existingCustomers: Array<{ id: string; name: string }>;
}

export interface CustomerDataEnvelope {
  data: CustomerResponse;
  warnings?: CustomerWarning[];
}

export interface CustomerDetailDataEnvelope {
  data: CustomerDetailResponse;
  warnings?: CustomerWarning[];
}

export function toCustomerResponse(record: CustomerRecord): CustomerResponse {
  return {
    id: record.id,
    name: record.name,
    phone: record.phone,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}
