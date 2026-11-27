import { Type, Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { PagedQueryDto } from '../common/validation/paged-query.dto';
import {
  IsInstantString,
  IsNumericString,
  IsMoneyString,
  IsPatientAgeShape,
  stableMessage,
} from '../common/validation/validators';
import { trimIfString } from '../common/validation/transforms';
import { IsEgyptianMobile, IsPersonName } from '../common/validation/egyptian-rules';
import { MAX_PAYMENT_SPLITS, PaymentSplitDto } from '../payments/payments.dto';
import { MAX_PATIENT_AGE } from '../domain/financial';

/**
 * Visit DTOs (FR-VISIT-001..009, FR-ANALYSIS-001..004 server rules + wave
 * FR-UX-001..008):
 * - line items are manual free-text entries (no catalog, FR-ANALYSIS-001),
 *   with per-item name 1..255 after trim and an OPTIONAL price — when present
 *   an exact 2-decimal money string (bounds enforced in the service via the
 *   domain helpers — negative values rejected, 0 is a legitimate complimentary
 *   analysis, DR-06); an ABSENT price stays unpriced (never 0, DR-53);
 * - `visitAt` is optional (defaults to server `now()`) and must be an absolute
 *   ISO-8601 instant; future values reject in the service (DR-20 → 422
 *   `VISIT_AT_FUTURE`);
 * - wave DR-51: `doctorName` and `patientAge` are PER-VISIT operational fields
 *   (the customer record keeps only name+phone); an absent age is legitimate;
 * - wave DR-52: `manualTotal` (optional) is the operator-approved final total;
 *   `payment` records the first payment INSIDE the same create transaction;
 *   `clientRequestId` makes repeated submissions return the SAME visit;
 * - PATCH semantics (FR-VISIT-004/005): all fields optional; when `lineItems`
 *   IS PRESENT it is the full replacement set (empty list → 422
 *   `LINE_ITEMS_EMPTY`, replacement that would violate the paid/settled
 *   balance → 409 `VISIT_OVERPAID` — FR-ANALYSIS-003/004 invariants);
 *   `manualTotal: null` CLEARS an approved manual total; an absent key keeps
 *   the current one.
 */

const NAME_REQUIRED = 'NAME_REQUIRED';
const NAME_LENGTH = 'NAME_LENGTH';
const ITEM_TYPE = 'LINE_ITEMS_INVALID_TYPE';
const ITEM_COUNT_LIMIT = 'LINE_ITEMS_TOO_MANY';
const CUSTOMER_ID_REQUIRED = 'CUSTOMER_ID_REQUIRED';
const CUSTOMER_ID_FORMAT = 'CUSTOMER_ID_INVALID_FORMAT';
const INSTANT_KEY = 'INVALID_INSTANT';
const AGE_FORMAT = 'PATIENT_AGE_INVALID';
const DOCTOR_LENGTH = 'DOCTOR_NAME_LENGTH';
const DOCTOR_REQUIRED = 'DOCTOR_NAME_REQUIRED';
const GENDER_INVALID = 'GENDER_INVALID';
const REQUEST_ID_FORMAT = 'CLIENT_REQUEST_ID_LENGTH';
const METHOD_REQUIRED = 'METHOD_REQUIRED';
const METHOD_FORMAT = 'METHOD_LENGTH';
const ADJUSTMENT_NOTE_LENGTH = 'ADJUSTMENT_NOTE_LENGTH';

/** Body-size bound (NFR-SEC-006, 100 KB) caps arrays naturally (~4k items); the
 * explicit DTO cap keeps validation costs linear and stable. */
const MAX_LINE_ITEMS = 1000;

export class LineItemDto {
  @Transform(trimIfString)
  @IsString()
  @IsNotEmpty({ message: NAME_REQUIRED })
  @Length(1, 255, { message: NAME_LENGTH })
  name!: string;

  /** Optional exact money (wave DR-53): absent ⇒ unpriced row, never 0. */
  @IsOptional()
  @Transform(trimIfString)
  @IsMoneyString(stableMessage('MONEY_MALFORMED'))
  price?: string | null;
}

/** Wave FR-UX-005: the optional first payment recorded atomically with the visit.
 * Two mutually exclusive shapes (mirroring CreatePaymentDto, completion DR-68):
 * - single (legacy, byte-identical): `{ amount, methodCode, paidAt? }`;
 * - mixed split: `{ amount, splits: [{amount, methodCode, paidAt?}, …] }` — the
 *   top-level `amount` is the payment TOTAL and Σ(splits[].amount) must equal
 *   it EXACTLY (422 PAYMENT_SPLIT_SUM_MISMATCH). The visit ride-along product
 *   rule is a TWO-or-THREE portion split (the third is optional) on DIFFERENT
 *   methods (422 PAYMENT_SPLIT_COUNT / PAYMENT_SPLIT_DUPLICATE_METHODS) —
 *   deliberately narrower than POST /visits/:id/payments (1..10, duplicates
 *   allowed): the new-visit UI ships two-or-three distinct methods and the
 *   server mirrors it.
 * `methodCode` together with `splits` is 422 PAYMENT_SPLIT_INVALID. */
export class CreateVisitPaymentDto {
  @IsMoneyString(stableMessage('MONEY_MALFORMED'))
  amount!: string;

  /** Legacy single-method field. Required when `splits` is absent; FORBIDDEN
   * together with `splits` (service throws 422 PAYMENT_SPLIT_INVALID). */
  @ValidateIf((o) => o.splits === undefined)
  @Transform(trimIfString)
  @IsString()
  @IsNotEmpty({ message: METHOD_REQUIRED })
  @Length(1, 64, { message: METHOD_FORMAT })
  methodCode?: string;

  /** Single-path payment instant (default server now(); future rejects). */
  @IsOptional()
  @IsInstantString(stableMessage(INSTANT_KEY))
  paidAt?: string;

  /** Mixed-payment portions (the visit rule: exactly two, distinct methods —
   * the service enforces the count/distinctness/sum on top of this shape). */
  @IsOptional()
  @IsArray({ message: 'PAYMENT_SPLIT_INVALID' })
  @ArrayMinSize(1, { message: 'PAYMENT_SPLIT_INVALID' })
  @ArrayMaxSize(MAX_PAYMENT_SPLITS, { message: 'PAYMENT_SPLIT_INVALID' })
  @ValidateNested({ each: true })
  @Type(() => PaymentSplitDto)
  splits?: PaymentSplitDto[];
}

/** Operator age-components brief (new-visit page): normalized YEARS / MONTHS
 * / DAYS components — non-negative integers within their natural component
 * bounds (years 0..150 = the system's HoKA age bound; months 0..11 and days
 * 0..30 — a full period rolls into the next unit, so larger values are a
 * modeling error, not an age). The SERVICE additionally requires at least
 * one positive component (an all-zero age is not an age). */
export class PatientAgeDto {
  /** Components are individually optional on the wire (an omitted part is
   * ZERO per the operator brief: '3 months 5 days' may carry no years key) —
   * the SERVICE normalizes absent parts to 0 and enforces the one positive
   * rule. */
  @IsOptional()
  @IsInt({ message: AGE_FORMAT })
  @Min(0, { message: AGE_FORMAT })
  @Max(MAX_PATIENT_AGE, { message: AGE_FORMAT })
  years?: number;

  @IsOptional()
  @IsInt({ message: AGE_FORMAT })
  @Min(0, { message: AGE_FORMAT })
  @Max(11, { message: AGE_FORMAT })
  months?: number;

  @IsOptional()
  @IsInt({ message: AGE_FORMAT })
  @Min(0, { message: AGE_FORMAT })
  @Max(30, { message: AGE_FORMAT })
  days?: number;
}

export class CreateVisitDto {
  @IsString()
  @IsNotEmpty({ message: CUSTOMER_ID_REQUIRED })
  @Matches(/^\d+$/, { message: CUSTOMER_ID_FORMAT })
  customerId!: string;

  @IsOptional()
  @IsInstantString(stableMessage(INSTANT_KEY))
  visitAt?: string;

  @IsArray({ message: ITEM_TYPE })
  @ArrayMaxSize(MAX_LINE_ITEMS, { message: ITEM_COUNT_LIMIT })
  @ValidateNested({ each: true })
  @Type(() => LineItemDto)
  lineItems!: LineItemDto[];

  /** Operator required-fields brief: the treating doctor is MANDATORY on
   * create (the legacy optional shape stays available on PATCH). */
  @Transform(trimIfString)
  @IsString()
  @IsNotEmpty({ message: DOCTOR_REQUIRED })
  @Length(1, 255, { message: DOCTOR_LENGTH })
  doctorName!: string;

  /** Age-components brief: MANDATORY { years, months, days } object on
   * create (the legacy single digit-string remains the PATCH contract — see
   * UpdateVisitDto). */
  @IsNotEmpty({ message: AGE_FORMAT })
  @ValidateNested()
  @Type(() => PatientAgeDto)
  patientAge!: PatientAgeDto;

  /** Gender brief: MANDATORY stable machine code — exactly one of
   * 'male' | 'female' (displayed localized as ذكر/أنثى). */
  @IsIn(['male', 'female'], { message: GENDER_INVALID })
  gender!: 'male' | 'female';

  /** Wave DR-52: operator-approved final total; ABSENT key = not approved. */
  @IsOptional()
  @IsMoneyString(stableMessage('MONEY_MALFORMED'))
  manualTotal?: string;

  /** Wave FR-UX-005: optional first payment in the SAME transaction. */
  @IsOptional()
  @ValidateNested()
  @Type(() => CreateVisitPaymentDto)
  payment?: CreateVisitPaymentDto;

  /** Wave FR-UX-008: idempotency key (1..64 after trim, stable shape). */
  @IsOptional()
  @Transform(trimIfString)
  @IsString()
  @Length(1, 64, { message: REQUEST_ID_FORMAT })
  @Matches(/^[^\s]+$/, { message: REQUEST_ID_FORMAT })
  clientRequestId?: string;
}

export class UpdateVisitCustomerDto {
  /** Shared patient-file fields (completion DR-69 + QA6 DR-71): an update
   * applies to the CUSTOMER RECORD (by the visit's customerId) and therefore
   * reflects on ALL visits linked to it. Omitted keys keep the current value;
   * no uniqueness is ever enforced (BR-02/BR-04) — a duplicate phone surfaces
   * as a WARNING. Content rules match the customers DTOs (person-name +
   * Egyptian mobile). */
  @IsOptional()
  @Transform(trimIfString)
  @IsString({ message: 'NAME_INVALID_TYPE' })
  @IsNotEmpty({ message: NAME_REQUIRED })
  @Length(1, 255, { message: NAME_LENGTH })
  @IsPersonName()
  name?: string;

  @IsOptional()
  @Transform(trimIfString)
  @IsString({ message: 'PHONE_INVALID_TYPE' })
  @IsNotEmpty({ message: 'PHONE_REQUIRED' })
  @Length(1, 32, { message: 'PHONE_LENGTH' })
  @Matches(/^[0-9+()\- ]{1,32}$/, { message: 'PHONE_FORMAT' })
  @IsEgyptianMobile()
  phone?: string;
}

export class UpdateVisitDto {
  // NOTE: `visitAt` is intentionally NOT accepted here (completion DR-67):
  // the visit instant is system-generated at creation and can never be edited.
  // `forbidNonWhitelisted` rejects any PATCH carrying it with a 400 envelope.

  @IsOptional()
  @IsArray({ message: ITEM_TYPE })
  @ArrayMaxSize(MAX_LINE_ITEMS, { message: ITEM_COUNT_LIMIT })
  @ValidateNested({ each: true })
  @Type(() => LineItemDto)
  lineItems?: LineItemDto[];

  /** Completion DR-69: atomic shared-patient update riding the SAME visit
   * transaction (never a partial customer+visit state). */
  @IsOptional()
  @ValidateNested()
  @Type(() => UpdateVisitCustomerDto)
  customer?: UpdateVisitCustomerDto;

  @IsOptional()
  @Transform(trimIfString)
  @IsString()
  @Length(1, 255, { message: DOCTOR_LENGTH })
  doctorName?: string;

  /** Gender brief: optional on PATCH (absent keeps the current value). */
  @IsOptional()
  @IsIn(['male', 'female'], { message: GENDER_INVALID })
  gender?: 'male' | 'female';

  /** Age UNION (patch parity with the create page): the LEGACY years-only
   * digit string (0..150) stays valid, and the SAME `{ years?, months?, days? }`
   * components object the create page sends is now accepted too — both must
   * carry a positive component (the service re-enforces the create rules). A
   * legacy years-only shape still records a years-only age (sub-units reset
   * to NULL, never mixed with stale sub-units). */
  @IsOptional()
  @IsPatientAgeShape(stableMessage(AGE_FORMAT))
  patientAge?: string | PatientAgeDto;

  /** Wave DR-52: approve/clear the manual total — `null` clears (must be able
   * to unapprove), a money string sets it; an ABSENT key keeps current. */
  @IsOptional()
  @IsMoneyString(stableMessage('MONEY_MALFORMED'))
  manualTotal?: string | null;
}

/** Wave DR-52: settlement creation payload (never a payment row). */
export class CreateAdjustmentDto {
  @IsMoneyString(stableMessage('MONEY_MALFORMED'))
  amount!: string;

  @IsOptional()
  @Transform(trimIfString)
  @IsString()
  @Length(0, 255, { message: ADJUSTMENT_NOTE_LENGTH })
  note?: string;
}

export class VisitListQueryDto extends PagedQueryDto {
  @IsOptional()
  @IsNumericString(stableMessage('CUSTOMER_ID_INVALID_FORMAT'))
  customerId?: string;

  @IsOptional()
  @IsInstantString(stableMessage(INSTANT_KEY))
  from?: string;

  @IsOptional()
  @IsInstantString(stableMessage(INSTANT_KEY))
  to?: string;

  /**
   * Case-insensitive contains on line-item names (FR-SEARCH-002 within
   * visits) — or SEVERAL analyses separated by « - » (tight dash tolerated on
   * zero hits, same as the /analyses search): the service parses the text via
   * `parseAnalysisTerms` and the list requires EVERY visit to hold ALL the
   * terms, one row per matching visit.
   */
  @IsOptional()
  @IsString({ message: 'ANALYSIS_NAME_INVALID_TYPE' })
  @Length(0, 255, { message: 'ANALYSIS_NAME_LENGTH' })
  analysisName?: string;
}

export class AnalysesSearchQueryDto extends PagedQueryDto {
  /**
   * The analyses-query text: case-insensitive contains on item names, or
   * SEVERAL analyses separated by « - » (the validated multi-analysis format —
   * `parseAnalysisTerms` in `visits.repository`): the visits returned hold ALL
   * the typed terms. Type/length guard unchanged (1..255 chars after trim).
   */
  @IsOptional()
  @IsString({ message: 'NAME_INVALID_TYPE' })
  @Length(0, 255, { message: 'NAME_LENGTH' })
  name?: string;

  @IsOptional()
  @IsInstantString(stableMessage(INSTANT_KEY))
  from?: string;

  @IsOptional()
  @IsInstantString(stableMessage(INSTANT_KEY))
  to?: string;
}
