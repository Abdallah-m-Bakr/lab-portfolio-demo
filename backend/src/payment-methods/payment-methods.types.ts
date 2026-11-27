/**
 * Payment-method response contracts (Phase 06): ids serialize as strings,
 * timestamps as ISO-8601 instants. Payment methods carry BOTH the stable
 * machine code and the operator-facing label (DECISIONS DR-28) — the UI sends
 * `methodCode` on payment mutations and renders `methodName` from responses.
 */

export interface PaymentMethodRecord {
  id: string;
  code: string;
  name: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface PaymentMethodEnvelope {
  data: PaymentMethodRecord;
}

export function toMethodResponse(row: {
  id: string;
  code: string;
  name: string;
  createdAt: Date;
  updatedAt: Date;
}): PaymentMethodRecord {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
