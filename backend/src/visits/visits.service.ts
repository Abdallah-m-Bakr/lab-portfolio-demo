import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { toDecimal, toMoneyString } from '../common/decimal';
import { parseInstantStrict } from '../common/datetime';
import { resolveRangePair, toBigIntId, type ResolvedRange } from '../common/query/query-helpers';
import type { PagedResult } from '../common/pagination';
import { DomainRuleError } from '../domain/errors';
import {
  MAX_PATIENT_AGE,
  MIN_PATIENT_AGE,
  checkPaymentBalance,
  resolveVisitTotal,
  validateLineItemPrice,
  validateManualTotal,
  validatePaymentAmount,
} from '../domain/financial';
import { lockVisitForPayment, readVisitFinancialStateInTx } from '../payments/payments.transaction';
import { parseAnalysisTerms, parseAnalysisTermsLoose } from './analysis-terms';
import { PrismaService } from '../prisma/prisma.service';
import {
  VisitsRepository,
  type LineItemSearchRecord,
  type LineItemSearchTotals,
  type VisitAggregateRecord,
  type VisitListItemRecord,
} from './visits.repository';
import type {
  AnalysesSearchQueryDto,
  CreateAdjustmentDto,
  CreateVisitDto,
  LineItemDto,
  UpdateVisitDto,
  VisitListQueryDto,
  CreateVisitPaymentDto,
  PatientAgeDto,
} from './visits.dto';
import { runValidatedAdjustmentCreate, runValidatedAdjustmentDelete } from './adjustments.transaction';
import type { CustomerWarning } from '../customers/customers.types';

/**
 * Visits business service (FR-VISIT-001..009 / FR-ANALYSIS-001..004 + wave
 * FR-UX-001..008):
 * - creates and line-item replacements run in ONE database transaction
 *   (FR-VISIT-008 atomicity — no partial visit is ever persisted); the wave
 *   keeps that atomicity while ALSO creating the first payment inside the
 *   same transaction (FR-UX-005);
 * - future `visitAt` is rejected (DR-20 → 422 `VISIT_AT_FUTURE`);
 * - a replacement set must keep ≥ 1 item (`LINE_ITEMS_EMPTY`, FR-ANALYSIS-003)
 *   and may never induce paid+settled > new total (`VISIT_OVERPAID`, 409);
 * - wave DR-53: unpriced items do NOT block creation and are never 0;
 * - wave DR-52: `manualTotal` is the operator-approved authoritative total;
 * - wave FR-UX-008: `clientRequestId` idempotency — repeated submits of the
 *   same key return the SAME visit (a concurrent duplicate loses the unique
 *   race and reads the winner).
 * The financial state is always re-read INSIDE the locked transaction, so the
 * same row lock that protects payments protects these edits too.
 */
@Injectable()
export class VisitsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly visitsRepository: VisitsRepository,
  ) {}

  async create(dto: CreateVisitDto): Promise<{ data: VisitAggregateRecord }> {
    const customerId = toBigIntId(dto.customerId);
    const visitAt = this.resolveVisitAt(dto.visitAt, 'VISIT_AT_FUTURE');
    const items = this.validatedLineItems(dto.lineItems);
    // Operator required-fields brief: the doctor and the three-part age are
    // DTO-mandatory on create (absent/empty ⇒ 400/422 before anything writes).
    const doctorName = dto.doctorName;
    const patientAge = this.resolvePatientAgeComponents(dto.patientAge);
    // Gender brief: DTO guarantees the exact machine code (no default).
    const gender = dto.gender;
    const manualTotal = this.resolveManualTotalForCreate(dto.manualTotal);
    const clientRequestId = dto.clientRequestId;

    // Wave FR-UX-008: pre-transaction idempotency probe — a repeated (slow
    // network, double tap) submission returns the ORIGINAL visit unchanged.
    if (clientRequestId !== undefined) {
      const existing = await this.visitsRepository.findByClientRequestId(clientRequestId);
      if (existing !== null) {
        return { data: existing };
      }
    }

    // First-payment pre-resolution: fail FAST before anything is created
    // (unknown method, future paidAt, malformed money, a bad split shape ⇒
    // nothing persists).
    const firstPayment = dto.payment === undefined ? undefined : this.resolveFirstPaymentPlan(dto.payment);

    let createdId: bigint | undefined;
    try {
      createdId = await this.prisma.$transaction(async (tx) => {
        const customer = await tx.customer.findUnique({ where: { id: customerId }, select: { id: true } });
        if (customer === null) {
          // Field-reference error on a body payload (A-07 decision): 422 — the
          // path-addressed customer 404s keep the CUSTOMER_NOT_FOUND code (DR-29).
          throw new DomainRuleError('VISIT_CUSTOMER_NOT_FOUND', { customerId: customerId.toString() });
        }

        const visit = await tx.visit.create({
          data: {
            customerId,
            visitAt,
            doctorName,
            patientAge: patientAge.years,
            patientAgeMonths: patientAge.months,
            patientAgeDays: patientAge.days,
            gender,
            ...(manualTotal === undefined ? {} : { manualTotal }),
            ...(clientRequestId === undefined ? {} : { clientRequestId }),
          },
        });
        await tx.analysisLineItem.createMany({
          data: items.map((item) => ({
            visitId: visit.id,
            name: item.name,
            ...(item.priceDecimal === undefined ? {} : { price: item.priceDecimal }),
          })),
        });

        if (firstPayment !== undefined) {
          // Same locked + re-read + re-validated toolkit as regular payments:
          // a violating first payment rolls the WHOLE visit creation back.
          const state = await readVisitFinancialStateInTx(tx, visit.id);
          if (state === null) {
            throw new DomainRuleError('VISIT_NOT_FOUND', { visitId: visit.id.toString() });
          }
          if (state.totalState === 'partial') {
            // Wave DR-53: a first payment needs a decided total — either every
            // item priced or an operator-approved manual total (422).
            throw new DomainRuleError('VISIT_TOTAL_UNRESOLVED', { visitId: visit.id.toString() });
          }
          if (firstPayment.kind === 'single') {
            const method = await tx.paymentMethod.findUnique({ where: { code: firstPayment.methodCode } });
            if (method === null) {
              throw new DomainRuleError('PAYMENT_METHOD_NOT_FOUND', {
                methodCode: firstPayment.methodCode,
              });
            }
            const balance = checkPaymentBalance({
              visitTotal: state.total,
              paidExcluding: state.paid,
              settledExcluding: state.settled,
              amount: firstPayment.amount,
            });
            if (!balance.ok) {
              throw new DomainRuleError(balance.code, { maxAllowed: toMoneyString(balance.maxAllowed) });
            }
            await tx.payment.create({
              data: {
                visitId: visit.id,
                amount: firstPayment.amount,
                methodId: method.id,
                paidAt: firstPayment.paidAt ?? new Date(),
              },
            });
          } else {
            // Mixed ride-along (new-visit «مختلط»): resolve EVERY portion's
            // method inside the same transaction, balance-check the TOTAL
            // (Σ portions — pre-validated to equal it exactly), then write ONE
            // Payment row per portion with its TRUE methodId. No component is
            // ever dropped or re-labeled. Deliberately NO PaymentSubmission
            // ledger row here (unlike POST /visits/:id/payments): the visit's
            // own clientRequestId unique key already dedupes the whole create
            // atomically, and `Payment.submissionId` NULL is the documented
            // legacy/keyless shape (schema DR-69).
            const resolvedMethods = await Promise.all(
              firstPayment.portions.map((portion) =>
                tx.paymentMethod.findUnique({ where: { code: portion.methodCode } }),
              ),
            );
            const portionMethods = firstPayment.portions.map((portion, index) => {
              const method = resolvedMethods[index];
              if (method === null || method === undefined) {
                throw new DomainRuleError('PAYMENT_METHOD_NOT_FOUND', {
                  methodCode: portion.methodCode,
                });
              }
              return method;
            });
            const balance = checkPaymentBalance({
              visitTotal: state.total,
              paidExcluding: state.paid,
              settledExcluding: state.settled,
              amount: firstPayment.amount,
            });
            if (!balance.ok) {
              throw new DomainRuleError(balance.code, { maxAllowed: toMoneyString(balance.maxAllowed) });
            }
            const portionRows = firstPayment.portions.map((portion, index) => ({
              amount: portion.amount,
              method: portionMethods[index] as NonNullable<(typeof portionMethods)[number]>,
              paidAt: portion.paidAt ?? new Date(),
            }));
            for (const row of portionRows) {
              await tx.payment.create({
                data: {
                  visitId: visit.id,
                  amount: row.amount,
                  methodId: row.method.id,
                  paidAt: row.paidAt,
                },
              });
            }
          }
        }

        return visit.id;
      });
    } catch (error) {
      // Wave FR-UX-008: a concurrent duplicate submit loses the unique race
      // (P2002 on clientRequestId) — respond idempotently with the winner.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002' &&
        Array.isArray(error.meta?.target) &&
        (error.meta?.target as string[]).includes('clientRequestId') &&
        clientRequestId !== undefined
      ) {
        const winner = await this.visitsRepository.findByClientRequestId(clientRequestId);
        if (winner !== null) {
          return { data: winner };
        }
      }
      throw error;
    }

    if (createdId === undefined) {
      throw new DomainRuleError('VISIT_NOT_FOUND');
    }
    const aggregate = await this.visitsRepository.findAggregate(createdId);
    if (aggregate === null) {
      throw new DomainRuleError('VISIT_NOT_FOUND');
    }
    return { data: aggregate };
  }

  /**
   * Paged visit list (FR-VISIT-009) — and the VISITS-ROW presentation of the
   * multi-analysis search (FR-SEARCH-002 extension): the optional
   * `analysisName` text is parsed by `parseAnalysisTerms` (`analysis-terms.ts`)
   * and handed to the repository as terms — ONE term keeps the exact contains
   * behavior; N>1 terms require the visit to hold ALL of them, so every row is
   * ONE matching VISIT (never one row per matched analysis, never a visit that
   * holds only some of the names). Zero-hit retries mirror the line-item
   * search: the tolerant tight-dash split (`cbc-urine`), then the honest
   * whole-string contains escape — a literal « - » name still finds its rows.
   */
  async list(query: VisitListQueryDto): Promise<PagedResult<VisitListItemRecord>> {
    const range: ResolvedRange = resolveRangePair(query.from, query.to);
    const baseParams = {
      customerId: query.customerId === undefined ? undefined : toBigIntId(query.customerId),
      visitAtFrom: range.from,
      visitAtToExclusive: range.toExclusive,
      page: query.page,
      pageSize: query.pageSize,
    };
    const nameQuery = query.analysisName?.trim() ?? '';
    if (nameQuery === '') {
      return this.visitsRepository.list(baseParams);
    }
    const terms = parseAnalysisTerms(nameQuery);
    const run = (termsList: string[]): Promise<PagedResult<VisitListItemRecord>> =>
      this.visitsRepository.list({ ...baseParams, analysisTerms: termsList });
    let result = await run(terms);
    if (result.meta.total === 0) {
      const looseTerms = parseAnalysisTermsLoose(nameQuery);
      if (looseTerms.join('\u0001') !== terms.join('\u0001')) {
        result = await run(looseTerms);
      }
      if (result.meta.total === 0 && terms.length > 1) {
        result = await run([nameQuery]);
      }
    }
    return result;
  }

  async findById(id: bigint): Promise<{ data: VisitAggregateRecord }> {
    const aggregate = await this.visitsRepository.findAggregate(id);
    if (aggregate === null) {
      throw new DomainRuleError('VISIT_NOT_FOUND', { visitId: id.toString() });
    }
    return { data: aggregate };
  }

  /**
   * Confirmed-edit endpoint body (FR-VISIT-004/005 + wave DR-51/DR-52 +
   * completion DR-69): `doctorName`/`patientAge` edit the per-visit
   * operational fields; a present `lineItems` array is the full replacement
   * set (item ids are regenerated by replace); `manualTotal` approves (money
   * string), keeps (absent) or clears (null) the operator total; a present
   * `customer` block updates the SHARED patient record (by the visit's own
   * customerId) in the SAME transaction — name/phone corrections reflect on
   * every visit linked to that record, with a duplicate-phone WARNING (never
   * a rejection, DR-03). `visitAt` is NOT editable — the recorded instant is
   * system-generated at creation (completion DR-67) and the DTO whitelist
   * rejects it at the boundary. The paid+settled ≤ total invariant is
   * re-validated against the PERSISTED rows inside the transaction (a
   * violating patch rolls back whole).
   */
  async update(
    id: bigint,
    dto: UpdateVisitDto,
  ): Promise<{ data: VisitAggregateRecord; warnings?: CustomerWarning[] }> {
    const replacement = dto.lineItems === undefined ? undefined : this.validatedLineItems(dto.lineItems);
    const patientAge = this.resolvePatientAgeUpdate(dto.patientAge);

    const customerUpdatedPhone: string | undefined = await this.prisma.$transaction(async (tx) => {
      await lockVisitForPayment(tx, id); // same write anchor as payment mutations (FR-PAY-009)
      const state = await readVisitFinancialStateInTx(tx, id);
      if (state === null) {
        throw new DomainRuleError('VISIT_NOT_FOUND', { visitId: id.toString() });
      }

      if (replacement !== undefined) {
        // Wave DR-52/53: while one is approved the authoritative total keeps
        // the existing manualTotal; otherwise the priced rows sum. The final
        // persisted-state check below covers every write combination.
        const baseTotal = resolveVisitTotal({
          items: replacement.map((item) => ({ price: item.priceDecimal ?? null })),
          manualTotal: state.manualTotal,
          manualTotalIsSet: state.manualTotal !== null,
        });
        if (state.paid.plus(state.settled).greaterThan(baseTotal.total)) {
          throw new DomainRuleError('VISIT_OVERPAID', {
            visitTotal: toMoneyString(baseTotal.total),
            occupied: toMoneyString(state.paid.plus(state.settled)),
          });
        }
        await tx.analysisLineItem.deleteMany({ where: { visitId: id } });
        await tx.analysisLineItem.createMany({
          data: replacement.map((item) => ({
            visitId: id,
            name: item.name,
            ...(item.priceDecimal === undefined ? {} : { price: item.priceDecimal }),
          })),
        });
      }

      const visitData: Prisma.VisitUpdateInput = {};
      if (dto.doctorName !== undefined) {
        visitData.doctorName = dto.doctorName;
      }
      if (dto.gender !== undefined) {
        visitData.gender = dto.gender;
      }
      if (patientAge !== undefined) {
        // PATCH-visit age parity with the create page: a components object
        // writes ALL three columns (the create-page contract — one part must
        // be positive, absent parts are 0); the LEGACY years-only string
        // stays a years-only edit — sub-units reset to NULL, never mixed
        // with stale months/days.
        if (patientAge.kind === 'components') {
          visitData.patientAge = patientAge.years;
          visitData.patientAgeMonths = patientAge.months;
          visitData.patientAgeDays = patientAge.days;
        } else {
          visitData.patientAge = patientAge.years;
          visitData.patientAgeMonths = null;
          visitData.patientAgeDays = null;
        }
      }

      if (dto.manualTotal !== undefined) {
        const manualTotal = this.resolveManualTotalForUpdate(dto.manualTotal);
        if (manualTotal === undefined) {
          // Defensive (DTO presence guarantees a decision was made).
          throw new DomainRuleError('MONEY_MALFORMED', { field: 'manualTotal' });
        }
        visitData.manualTotal = manualTotal; // Decimal | null (null = clear)
      }

      if (Object.keys(visitData).length > 0) {
        await tx.visit.update({ where: { id }, data: visitData });
      }

      // Completion DR-69: the shared patient record updates in the SAME
      // transaction (atomic visit+customer — never a partial state). The
      // target is resolved by the visit's OWN customerId, never by name.
      if (
        dto.customer !== undefined &&
        (dto.customer.name !== undefined || dto.customer.phone !== undefined)
      ) {
        const owner = await tx.visit.findUnique({ where: { id }, select: { customerId: true } });
        if (owner === null) {
          throw new DomainRuleError('VISIT_NOT_FOUND', { visitId: id.toString() });
        }
        await tx.customer.update({
          where: { id: owner.customerId },
          data: {
            ...(dto.customer.name === undefined ? {} : { name: dto.customer.name }),
            ...(dto.customer.phone === undefined ? {} : { phone: dto.customer.phone }),
          },
        });
        return dto.customer.phone;
      }

      // Final invariant backstop over the PERSISTED state (all writes applied):
      // paid + settled may never exceed the authoritative total (409 + rollback).
      const after = await readVisitFinancialStateInTx(tx, id);
      if (after === null) {
        throw new DomainRuleError('VISIT_NOT_FOUND', { visitId: id.toString() });
      }
      if (after.paid.plus(after.settled).greaterThan(after.total)) {
        throw new DomainRuleError('VISIT_OVERPAID', {
          visitTotal: toMoneyString(after.total),
          occupied: toMoneyString(after.paid.plus(after.settled)),
        });
      }
      return undefined;
    });

    const aggregate = await this.visitsRepository.findAggregate(id);
    if (aggregate === null) {
      throw new DomainRuleError('VISIT_NOT_FOUND');
    }
    // DR-03 duplicate-phone hint: advisory only (never a rejection), listing
    // the OTHER customers sharing the corrected phone.
    let warnings: CustomerWarning[] | undefined;
    if (customerUpdatedPhone !== undefined) {
      const matches = await this.prisma.customer.findMany({
        where: { phone: customerUpdatedPhone, NOT: { visits: { some: { id } } } },
        select: { id: true, name: true },
        take: 2,
        orderBy: { id: 'asc' },
      });
      if (matches.length > 0) {
        warnings = [
          {
            code: 'DUPLICATE_PHONE',
            messageKey: 'DUPLICATE_PHONE',
            existingCustomers: matches.map((row) => ({ id: row.id.toString(), name: row.name })),
          },
        ];
      }
    }
    return warnings === undefined ? { data: aggregate } : { data: aggregate, warnings };
  }

  /** Wave DR-52: record an operator-approved settlement (never a payment row). */
  async createAdjustment(visitId: bigint, dto: CreateAdjustmentDto): Promise<{ data: VisitAggregateRecord }> {
    await runValidatedAdjustmentCreate(this.prisma, {
      visitId,
      amount: dto.amount,
      note: dto.note === undefined ? null : dto.note,
    });
    const aggregate = await this.visitsRepository.findAggregate(visitId);
    if (aggregate === null) {
      throw new DomainRuleError('VISIT_NOT_FOUND');
    }
    return { data: aggregate };
  }

  /** Wave DR-52: delete a settlement; totals recompute from persisted rows. */
  async deleteAdjustment(visitId: bigint, adjustmentId: bigint): Promise<{ data: VisitAggregateRecord }> {
    await runValidatedAdjustmentDelete(this.prisma, visitId, adjustmentId);
    const aggregate = await this.visitsRepository.findAggregate(visitId);
    if (aggregate === null) {
      throw new DomainRuleError('VISIT_NOT_FOUND');
    }
    return { data: aggregate };
  }

  /** Restrict-first delete (FR-VISIT-007, DR-04): payments/settlements → 409, else cascade items. */
  async remove(id: bigint): Promise<void> {
    if (!(await this.visitsRepository.exists(id))) {
      throw new DomainRuleError('VISIT_NOT_FOUND', { visitId: id.toString() });
    }
    const [paymentCount, adjustmentCount] = await Promise.all([
      this.visitsRepository.countPaymentsOf(id),
      this.visitsRepository.countAdjustmentsOf(id),
    ]);
    if (paymentCount > 0 || adjustmentCount > 0) {
      throw new DomainRuleError('RELATED_RECORDS_EXIST', {
        paymentCount: String(paymentCount),
        adjustmentCount: String(adjustmentCount),
      });
    }
    await this.visitsRepository.delete(id); // payments RESTRICT remains the backstop (→ 409).
  }

  /** Analysis-name search joined to visit/customer context (FR-SEARCH-002). */
  async lineItemSearch(
    query: AnalysesSearchQueryDto,
  ): Promise<PagedResult<LineItemSearchRecord> & { totals: LineItemSearchTotals }> {
    const range = resolveRangePair(query.from, query.to);
    return this.visitsRepository.listLineItems({
      name: query.name,
      visitAtFrom: range.from,
      visitAtToExclusive: range.toExclusive,
      page: query.page,
      pageSize: query.pageSize,
    });
  }

  /** DR-20 guard: parse strictly; `undefined` → server `now()` (retroactive recording). */
  private resolveVisitAt(raw: string | undefined, futureCode: 'VISIT_AT_FUTURE' | 'PAID_AT_FUTURE'): Date {
    const instant = raw === undefined ? new Date() : parseInstantStrict(raw);
    if (instant === null) {
      throw new DomainRuleError('INVALID_INSTANT');
    }
    if (instant.getTime() > Date.now()) {
      throw new DomainRuleError(futureCode, {
        submitted: instant.toISOString(),
        now: new Date().toISOString(),
      });
    }
    return instant;
  }

  /** Full single-money bounds on a first-payment amount (`0 < v ≤ max`).
   * `MONEY_NOT_POSITIVE` is re-labelled `PAYMENT_AMOUNT_NOT_POSITIVE` so the
   * ride-along path stays in the SAME error-code family as its balance kernel
   * (the dedicated payments endpoint keeps its raw violation codes). */
  private assureFirstPaymentAmount(raw: string): Prisma.Decimal {
    const violation = validatePaymentAmount(raw);
    if (violation === 'MONEY_NOT_POSITIVE') {
      throw new DomainRuleError('PAYMENT_AMOUNT_NOT_POSITIVE', { field: 'payment.amount' });
    }
    if (violation !== null) {
      throw new DomainRuleError(violation, { field: 'payment.amount' });
    }
    return toDecimal(raw);
  }

  /** New-visit first-payment pre-resolution: the validated plan for EITHER the
   * legacy single shape or the «مختلط» split (two or three portions — the third
   * is optional — on all-DIFFERENT methods, Σ portions == total exactly; the
   * shipped UI rule, enforced server-side). `methodCode` + `splits` together is
   * the same 422 shape violation as POST /visits/:id/payments. */
  private resolveFirstPaymentPlan(dto: CreateVisitPaymentDto):
    | { kind: 'single'; amount: Prisma.Decimal; methodCode: string; paidAt: Date | undefined }
    | {
        kind: 'mixed';
        amount: Prisma.Decimal;
        portions: Array<{ amount: Prisma.Decimal; methodCode: string; paidAt: Date | undefined }>;
      } {
    const sharedPaidAt =
      dto.paidAt === undefined ? undefined : this.resolveVisitAt(dto.paidAt, 'PAID_AT_FUTURE');
    if (dto.splits === undefined) {
      // Legacy single shape — byte-identical behavior (DTO guarantees the code).
      return {
        kind: 'single',
        amount: toDecimal(dto.amount),
        methodCode: dto.methodCode as string,
        paidAt: sharedPaidAt,
      };
    }
    if (dto.methodCode !== undefined) {
      throw new DomainRuleError('PAYMENT_SPLIT_INVALID', { reason: 'METHOD_CODE_WITH_SPLITS' });
    }
    // Ride-along product rule: TWO or THREE portions (the third is optional)…
    if (dto.splits.length < 2 || dto.splits.length > 3) {
      throw new DomainRuleError('PAYMENT_SPLIT_COUNT', {
        expected: '2..3',
        actual: String(dto.splits.length),
      });
    }
    // …all on DIFFERENT methods (a same-method pair is one payment, not a mix).
    const codes = dto.splits.map((split) => split.methodCode.trim());
    const duplicated = codes.find((code, index) => codes.indexOf(code) !== index);
    if (duplicated !== undefined) {
      throw new DomainRuleError('PAYMENT_SPLIT_DUPLICATE_METHODS', { methodCode: duplicated });
    }
    const amount = this.assureFirstPaymentAmount(dto.amount);
    const portions = dto.splits.map((split, index) => ({
      amount: this.assureFirstPaymentAmount(split.amount),
      methodCode: codes[index] ?? split.methodCode,
      paidAt: split.paidAt === undefined ? sharedPaidAt : this.resolveVisitAt(split.paidAt, 'PAID_AT_FUTURE'),
    }));
    const portionsSum = portions.reduce((sum, portion) => sum.plus(portion.amount), new Prisma.Decimal(0));
    if (!portionsSum.equals(amount)) {
      throw new DomainRuleError('PAYMENT_SPLIT_SUM_MISMATCH', {
        expected: toMoneyString(amount),
        actual: toMoneyString(portionsSum),
      });
    }
    return { kind: 'mixed', amount, portions };
  }

  /** Age-components brief (new-visit page): the DTO already guarantees
   * integer components within their natural bounds (years 0..150,
   * months 0..11, days 0..30). The SERVICE re-checks the one domain rule the
   * DTO cannot express positionally: at least ONE component must be positive
   * (an all-zero age is not an age — 422 PATIENT_AGE_INVALID, nothing
   * written). */
  private resolvePatientAgeComponents(dtoAge: PatientAgeDto): {
    years: number;
    months: number;
    days: number;
  } {
    // An absent component is ZERO (operator brief: parts may be omitted).
    const years = dtoAge.years ?? 0;
    const months = dtoAge.months ?? 0;
    const days = dtoAge.days ?? 0;
    if (
      years < MIN_PATIENT_AGE ||
      years > MAX_PATIENT_AGE ||
      months < 0 ||
      months > 11 ||
      days < 0 ||
      days > 30
    ) {
      // Defensive: the DTO decorators already reject these (belt & suspenders
      // for direct-service callers).
      throw new DomainRuleError('PATIENT_AGE_INVALID', { field: 'patientAge' });
    }
    if (years === 0 && months === 0 && days === 0) {
      throw new DomainRuleError('PATIENT_AGE_INVALID', {
        field: 'patientAge',
        reason: 'ALL_ZERO',
      });
    }
    return { years, months, days };
  }

  /** LEGACY years-only resolver (PATCH contract): digit string 0..150. */
  private resolvePatientAgeLegacy(raw: string | undefined): number | undefined {
    if (raw === undefined) {
      return undefined;
    }
    const age = Number.parseInt(raw, 10);
    if (Number.isNaN(age) || age < MIN_PATIENT_AGE || age > MAX_PATIENT_AGE) {
      throw new DomainRuleError('PATIENT_AGE_INVALID', { field: 'patientAge' });
    }
    return age;
  }

  /**
   * PATCH-visit age UNION resolver: the create-page components object → the
   * full components write (create rules enforced by
   * [[resolvePatientAgeComponents]] — bounds + one-positive); the legacy
   * years-only digit string → the years-only write. `undefined` keeps the
   * stored age untouched.
   */
  private resolvePatientAgeUpdate(
    raw: string | PatientAgeDto | undefined,
  ):
    | { kind: 'components'; years: number; months: number; days: number }
    | { kind: 'legacy'; years: number }
    | undefined {
    if (raw === undefined) {
      return undefined;
    }
    if (typeof raw === 'string') {
      const years = this.resolvePatientAgeLegacy(raw);
      if (years === undefined) {
        // Unreachable: resolvePatientAgeLegacy throws on an invalid string
        // and only maps `undefined` back for an `undefined` input (above).
        return undefined;
      }
      return { kind: 'legacy', years };
    }
    return { kind: 'components', ...this.resolvePatientAgeComponents(raw) };
  }

  /** Wave DR-52 create-time manual-total application (bounds-checked money). */
  private resolveManualTotalForCreate(raw: string | undefined): Prisma.Decimal | undefined {
    if (raw === undefined) {
      return undefined;
    }
    const violation = validateManualTotal(raw);
    if (violation !== null) {
      throw new DomainRuleError(violation, { field: 'manualTotal' });
    }
    return toDecimal(raw);
  }

  /**
   * Wave DR-52 update-time manual-total resolution:
   * absent key ⇒ keep (`undefined`), `null`/'' ⇒ clear (`null`),
   * money string ⇒ bounds-validated money.
   */
  private resolveManualTotalForUpdate(raw: string | null | undefined): Prisma.Decimal | undefined | null {
    if (raw === undefined) {
      return undefined;
    }
    if (raw === null || raw === '') {
      return null;
    }
    const violation = validateManualTotal(raw);
    if (violation !== null) {
      throw new DomainRuleError(violation, { field: 'manualTotal' });
    }
    return toDecimal(raw);
  }

  /** Owns the ≥1 item rule + per-item financial bounds (pure, pre-transaction). */
  private validatedLineItems(items: LineItemDto[]): Array<{ name: string; priceDecimal?: Prisma.Decimal }> {
    if (items.length === 0) {
      throw new DomainRuleError('LINE_ITEMS_EMPTY');
    }
    return items.map((item) => {
      if (item.price === undefined || item.price === null || item.price === '') {
        return { name: item.name };
      }
      const violation = validateLineItemPrice(item.price);
      if (violation !== null) {
        throw new DomainRuleError(violation, { field: 'lineItems[].price' });
      }
      return { name: item.name, priceDecimal: toDecimal(item.price) };
    });
  }
}
