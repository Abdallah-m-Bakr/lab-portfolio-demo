import { HttpStatus } from '@nestjs/common';

/**
 * Stable domain-error registry (SRS §1.4: errors are code-first — stable
 * machine `code` + `messageKey`, DECISIONS DR-13).
 *
 * `DomainRuleError` carries one of these codes; the AllExceptionsFilter looks
 * the HTTP status up here so business modules never hard-code status numbers.
 * Every new thrown code MUST be registered below — an unregistered code would
 * degrade to a generic 500, which the tests would surface).
 */
export const DOMAIN_ERROR_STATUS: Record<string, HttpStatus> = {
  // ---- not found (addressed resource / referenced record missing) ----
  CUSTOMER_NOT_FOUND: HttpStatus.NOT_FOUND,
  VISIT_NOT_FOUND: HttpStatus.NOT_FOUND,
  PAYMENT_NOT_FOUND: HttpStatus.NOT_FOUND,

  // ---- deletion restrictions (restrict-first, DECISIONS DR-04) ----
  RELATED_RECORDS_EXIST: HttpStatus.CONFLICT,

  // ---- visit / line-item rules (FR-VISIT-001/008, FR-ANALYSIS-003/004) ----
  VISIT_AT_FUTURE: HttpStatus.UNPROCESSABLE_ENTITY,
  PAID_AT_FUTURE: HttpStatus.UNPROCESSABLE_ENTITY,
  LINE_ITEMS_EMPTY: HttpStatus.UNPROCESSABLE_ENTITY,
  /** POST /visits body references an unknown customerId (field-reference 422 —
   * NOT the path-addressed `CUSTOMER_NOT_FOUND`, which stays 404). */
  VISIT_CUSTOMER_NOT_FOUND: HttpStatus.UNPROCESSABLE_ENTITY,
  /** Repricing/removal would make Σ payments > new total (409 per SRS FR-ANALYSIS-003). */
  VISIT_OVERPAID: HttpStatus.CONFLICT,

  // ---- money bounds (SRS §1.4 / DR-06) ----
  MONEY_MALFORMED: HttpStatus.UNPROCESSABLE_ENTITY,
  MONEY_NEGATIVE: HttpStatus.UNPROCESSABLE_ENTITY,
  MONEY_NOT_POSITIVE: HttpStatus.UNPROCESSABLE_ENTITY,
  MONEY_EXCEEDS_MAX: HttpStatus.UNPROCESSABLE_ENTITY,
  PAYMENT_AMOUNT_NOT_POSITIVE: HttpStatus.UNPROCESSABLE_ENTITY,

  // ---- payment balance rule (FR-PAY-008; TASK: 422 + stable messageKey) ----
  PAYMENT_EXCEEDS_BALANCE: HttpStatus.UNPROCESSABLE_ENTITY,

  // ---- completion wave: mixed payment (DR-68) ----
  /** Shape violation: `methodCode` alongside `splits`, non-array/empty/oversized
   * splits, or a bad portion payload (422 — nothing written). */
  PAYMENT_SPLIT_INVALID: HttpStatus.UNPROCESSABLE_ENTITY,
  /** Σ portion amounts ≠ the requested transaction amount (422 — exactness rule). */
  PAYMENT_SPLIT_SUM_MISMATCH: HttpStatus.UNPROCESSABLE_ENTITY,
  /** New-visit mixed first payment: the visit ride-along split is TWO-or-THREE
   * methods by product rule (the third is optional) — any other count rejects. */
  PAYMENT_SPLIT_COUNT: HttpStatus.UNPROCESSABLE_ENTITY,
  /** New-visit mixed first payment: the portion methods must all be DIFFERENT
   * payment methods (422 — a same-method pair is one payment, not a mix). */
  PAYMENT_SPLIT_DUPLICATE_METHODS: HttpStatus.UNPROCESSABLE_ENTITY,

  // ---- payment methods (FR-PAY-003: missing method → 422) ----
  PAYMENT_METHOD_NOT_FOUND: HttpStatus.UNPROCESSABLE_ENTITY,

  // ---- wave: settlements (VisitAdjustment, DR-52) ----
  ADJUSTMENT_AMOUNT_NOT_POSITIVE: HttpStatus.UNPROCESSABLE_ENTITY,
  ADJUSTMENT_EXCEEDS_BALANCE: HttpStatus.UNPROCESSABLE_ENTITY,

  // ---- wave: visit enrichment fields (DR-51) ----
  PATIENT_AGE_INVALID: HttpStatus.UNPROCESSABLE_ENTITY,
  /** Operator required-fields brief: doctorName missing/blank on visit create. */
  DOCTOR_NAME_REQUIRED: HttpStatus.UNPROCESSABLE_ENTITY,
  /** Gender brief: missing/unknown gender code on visit create/patch. */
  GENDER_INVALID: HttpStatus.UNPROCESSABLE_ENTITY,
  DOCTOR_NAME_LENGTH: HttpStatus.UNPROCESSABLE_ENTITY,
  /** First payment inside visit creation when the total is not yet resolvable
   * (some items unpriced AND no manual total) — DR-53. */
  VISIT_TOTAL_UNRESOLVED: HttpStatus.UNPROCESSABLE_ENTITY,
  MANUAL_TOTAL_BOUNDS: HttpStatus.UNPROCESSABLE_ENTITY,

  // ---- wave: global search (bounded results; FR-UX-006) ----
  SEARCH_QUERY_REQUIRED: HttpStatus.UNPROCESSABLE_ENTITY,
  SEARCH_QUERY_LENGTH: HttpStatus.UNPROCESSABLE_ENTITY,
  /** Search-completion wave: unknown `category` value on the paged probe (422). */
  SEARCH_CATEGORY: HttpStatus.UNPROCESSABLE_ENTITY,

  // ---- payment-method management (Phase 06 / DR-42: additive reference data) ----
  PAYMENT_METHOD_NAME_TAKEN: HttpStatus.UNPROCESSABLE_ENTITY,
  PAYMENT_METHOD_NAME_REQUIRED: HttpStatus.UNPROCESSABLE_ENTITY,
  PAYMENT_METHOD_NAME_LENGTH: HttpStatus.UNPROCESSABLE_ENTITY,

  // ---- timestamp semantics (SRS §1.4 instants; DR-20 future rejection) ----
  INVALID_INSTANT: HttpStatus.UNPROCESSABLE_ENTITY,

  // ---- date-range filter semantics (SRS §1.4; never silently ignored) ----
  DATE_RANGE_INCOMPLETE: HttpStatus.UNPROCESSABLE_ENTITY,
  DATE_RANGE_INVALID_INSTANT: HttpStatus.UNPROCESSABLE_ENTITY,
  DATE_RANGE_ORDER: HttpStatus.UNPROCESSABLE_ENTITY,

  // ---- dashboard chart-window semantics (Phase 05, DR-38: exactly 7 exact day bounds) ----
  DAYS_INCOMPLETE: HttpStatus.UNPROCESSABLE_ENTITY,
  DAYS_INVALID_TYPE: HttpStatus.UNPROCESSABLE_ENTITY,
};

/** Possible error-item detail keys surfaced for client messaging (exact money bounds, references). */
export type ErrorDetails = Readonly<Record<string, string>>;
