import { apiGet, apiSend } from './client';
import type { CustomerWarning } from './customers';
import type { PageMeta } from './customers';

/**
 * Visits API (Phase 05 — FR-VISIT-001..009, FR-SEARCH-003/006; wave
 * FR-UX-004..008). Line items and money travel as exact strings (DR-14);
 * unpriced items carry `price: null` (DR-53 — optional prices). The totals
 * envelope is ALWAYS the server's `{ visitTotal, totalSource, totalState,
 * paid, settled, outstanding }` — the frontend never derives a money figure.
 * The list filter pair (`from`/`to`) is INCLUSIVE at both ends on the wire —
 * the backend widens `to` microsecond-exclusively (`upperBoundToExclusive`),
 * so the UI sends day/period ends as plain date values.
 */

export interface VisitLineItemRecord {
  id: string;
  name: string;
  /** Exact money string, or null when the item is deliberately unpriced (DR-53). */
  price: string | null;
}

export interface VisitPaymentRecord {
  id: string;
  amount: string;
  paidAt: string;
  methodCode: string;
  methodName: string;
}

/** Wave DR-52: an operator-approved outstanding reduction (never a payment). */
export interface VisitAdjustmentRecord {
  id: string;
  amount: string;
  note: string | null;
  createdAt: string;
}

export interface VisitTotals {
  /** Authoritative total (manual ?? Σ priced items). */
  visitTotal: string;
  /** 'manual' when an approved manual total is set; 'items' when derived from prices. */
  totalSource: 'manual' | 'items';
  /** 'partial' when items exist unpriced AND no manual total — payments stay blocked. */
  totalState: 'complete' | 'partial';
  paid: string;
  /** Σ settlements (never part of the collections axis). */
  settled: string;
  /** visitTotal − paid − settled. */
  outstanding: string;
}

export interface VisitBaseRecord {
  id: string;
  visitAt: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  /** Wave DR-51: per-visit operational fields (never customer-file fields). */
  doctorName: string | null;
  /** Patient age recorded on THIS visit (years component, 0..150). */
  patientAge: number | null;
  /** Age sub-units (NULL on legacy rows and years-only edits). */
  patientAgeMonths: number | null;
  patientAgeDays: number | null;
  /** Stable machine code 'male' | 'female' (NULL on legacy rows). */
  gender: 'male' | 'female' | null;
  createdAt: string;
  updatedAt: string;
  totals: VisitTotals;
}

/** Row of `GET /visits` — includes the visit's line items (name + exact price
 * string, null when unpriced per DR-53) so home/visits tables can show WHICH
 * analyses ran with their financial values straight from the server. */
export interface VisitListItemRecord extends VisitBaseRecord {
  lineItemCount: number;
  paymentCount: number;
  /** Analysis names for the visits-in-period report (FR-REPORT-001/002). */
  analysisNames: string[];
  /** Per-item name + money string (DR-14 money exact strings, null = unpriced DR-53). */
  lineItems: Array<{ name: string; price: string | null }>;
}

/** Full aggregate of `GET /visits/:id`, create/update responses. */
export interface VisitAggregateRecord extends VisitBaseRecord {
  customer: { id: string; name: string; phone: string };
  lineItems: VisitLineItemRecord[];
  payments: VisitPaymentRecord[];
  /** Newest-first settlements ledger (wave DR-52). */
  adjustments: VisitAdjustmentRecord[];
}

export interface VisitListEnvelope {
  data: VisitListItemRecord[];
  meta: PageMeta;
}

export interface VisitEnvelope {
  data: VisitAggregateRecord;
}

export interface VisitListParams {
  /** Inclusive ISO instant — start of the local period. */
  from?: string;
  /** Inclusive ISO instant — end of the local period. */
  to?: string;
  /**
   * Analysis-name search text (FR-SEARCH-002 within visits): ONE name keeps
   * the contains behavior; SEVERAL « - »-separated names (tight dash
   * tolerated on zero hits) require the visit to hold ALL of them — one row
   * per matching visit. The raw text goes to the server verbatim; the server
   * owns the parsing (the client's `lib/analysis-terms` only mirrors it to
   * pick the presenting table).
   */
  analysisName?: string;
  page?: number;
  pageSize?: number;
}

export interface LineItemInput {
  name: string;
  /** Omitted/empty → the item is unpriced (DR-53) and excluded from the derived total. */
  price?: string;
}

/** One portion of a mixed first payment (new-visit «مختلط»): exact money on a
 * real payment-method code. */
export interface FirstPaymentSplitInput {
  amount: string;
  methodCode: string;
  /** Optional ISO instant; omitted → server `now()`. */
  paidAt?: string;
}

/** Ride-along first payment (FR-UX-005): exactly ONE of the two shapes —
 * single-method (legacy) or a mixed split (Σ splits must equal the total
 * exactly; the server enforces two DISTINCT methods for the ride-along). */
export type FirstPaymentInput =
  | { amount: string; methodCode: string; paidAt?: string }
  | { amount: string; splits: FirstPaymentSplitInput[]; paidAt?: string };

export interface CreateVisitInput {
  customerId: string;
  /** Optional ISO instant; omitted → server `now()`. The UI never sends it —
   * the visit instant is SYSTEM-generated (completion DR-67). Kept on the
   * input type only for API-level backward compatibility. */
  visitAt?: string;
  lineItems: LineItemInput[];
  /** Operator required-fields brief: the treating doctor is MANDATORY. */
  doctorName: string;
  /** Operator age-components brief: MANDATORY { years, months, days } — each
   * a non-negative int within its component bound (years 0..150, months
   * 0..11, days 0..30); an omitted part is 0; at least one part > 0. */
  patientAge: { years: number; months: number; days: number };
  /** Gender brief: MANDATORY machine code (no default on the form). */
  gender: 'male' | 'female';
  /** Wave DR-52: approved manual total — overrides the derived items sum. */
  manualTotal?: string;
  /** Wave FR-UX-008: ride-along first payment (its own transaction-coupled rules). */
  payment?: FirstPaymentInput;
  /** Wave FR-UX-008: client-generated idempotency key (stable across retries). */
  clientRequestId?: string;
}

/** Completion DR-69: shared-patient fields (name/phone) updated on the
 * CUSTOMER RECORD by the visit's own customerId — the correction reflects on
 * ALL visits linked to that record. Omitted keys keep the current value. */
export interface VisitCustomerUpdateInput {
  name?: string;
  phone?: string;
}

export interface UpdateVisitInput {
  /** The visit instant is NOT editable (completion DR-67) — sending `visitAt`
   * is rejected by the server with a 400 UNKNOWN_FIELD envelope. */
  lineItems?: LineItemInput[];
  /** Completion DR-69: atomic shared-patient update riding the SAME visit
   * transaction; a duplicate phone comes back as a WARNING (never rejected). */
  customer?: VisitCustomerUpdateInput;
  /** Absent key keeps the field; an EMPTY string is never sent (the doctor is
   * required by the same rule as the create page, in the edit dialog). */
  doctorName?: string | null;
  /** Age union (patch parity with the create page): the create-page
   * `{ years, months, days }` components object (an absent part is 0, at
   * least one must be positive — the server re-enforces it), or the legacy
   * years-only digit string (which also clears the sub-units). */
  patientAge?: string | { years?: number; months?: number; days?: number };
  /** Gender machine code (absent keeps the current value). */
  gender?: 'male' | 'female';
  /**
   * Absent keeps the manual total; a new string replaces it; `null` clears it,
   * after which the items sum is re-derived (DR-52).
   */
  manualTotal?: string | null;
}

/** `GET /visits` — optional inclusive visitAt window + analysis-name search (FR-SEARCH-003/002). */
export function listVisits(params: VisitListParams = {}): Promise<VisitListEnvelope> {
  const search = new URLSearchParams();
  if (params.from !== undefined) {
    search.append('from', params.from);
  }
  if (params.to !== undefined) {
    search.append('to', params.to);
  }
  if (params.analysisName !== undefined) {
    search.append('analysisName', params.analysisName);
  }
  if (params.page !== undefined) {
    search.append('page', String(params.page));
  }
  if (params.pageSize !== undefined) {
    search.append('pageSize', String(params.pageSize));
  }
  const suffix = search.size > 0 ? `?${search.toString()}` : '';
  return apiGet<VisitListEnvelope>(`/visits${suffix}`);
}

/** `POST /visits` — FR-UX-008: `clientRequestId` makes retries replay ONE visit. */
export function createVisit(input: CreateVisitInput): Promise<VisitEnvelope> {
  return apiSend<VisitEnvelope>('/visits', 'POST', input);
}

/** `GET /visits/:id` */
export function getVisit(id: string): Promise<VisitEnvelope> {
  return apiGet<VisitEnvelope>(`/visits/${encodeURIComponent(id)}`);
}

/** `PATCH /visits/:id` — lineItems are a full REPLACEMENT set when present. */
/** PATCH /visits/:id response — the aggregate plus optional duplicate-phone
 * warnings raised by the atomic customer update (completion DR-69). */
export interface VisitMutationEnvelope extends VisitEnvelope {
  warnings?: CustomerWarning[];
}

export function updateVisit(id: string, input: UpdateVisitInput): Promise<VisitMutationEnvelope> {
  return apiSend<VisitMutationEnvelope>(`/visits/${encodeURIComponent(id)}`, 'PATCH', input);
}

/** `DELETE /visits/:id` — 204; 409 `RELATED_RECORDS_EXIST` when payments/settlements exist. */
export async function deleteVisit(id: string): Promise<void> {
  await apiSend<unknown>(`/visits/${encodeURIComponent(id)}`, 'DELETE');
}

// ---- wave DR-52: settlements ledger ---------------------------------------------------

export interface CreateAdjustmentInput {
  /** Exact 2-decimal money string (never a float). */
  amount: string;
  /** Free operator note (≤ 255 chars, optional). */
  note?: string;
}

/** `POST /visits/:id/adjustments` — records a settlement; replies with fresh totals. */
export function createAdjustment(visitId: string, input: CreateAdjustmentInput): Promise<VisitEnvelope> {
  return apiSend<VisitEnvelope>(`/visits/${encodeURIComponent(visitId)}/adjustments`, 'POST', input);
}

/** `DELETE /visits/:id/adjustments/:adjustmentId` — removes ONE settlement row. */
export function deleteAdjustment(visitId: string, adjustmentId: string): Promise<VisitEnvelope> {
  return apiSend<VisitEnvelope>(
    `/visits/${encodeURIComponent(visitId)}/adjustments/${encodeURIComponent(adjustmentId)}`,
    'DELETE',
  );
}

/** Visit-history rows for a customer (`GET /customers/:id/visits`). */
export function listCustomerVisits(
  customerId: string,
  params: { page?: number; pageSize?: number } = {},
): Promise<VisitListEnvelope> {
  const search = new URLSearchParams();
  if (params.page !== undefined) {
    search.append('page', String(params.page));
  }
  if (params.pageSize !== undefined) {
    search.append('pageSize', String(params.pageSize));
  }
  const suffix = search.size > 0 ? `?${search.toString()}` : '';
  return apiGet<VisitListEnvelope>(`/customers/${encodeURIComponent(customerId)}/visits${suffix}`);
}
