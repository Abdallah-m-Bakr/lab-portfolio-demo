import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { parseInstantStrict } from '../common/datetime';
import { toDecimal, toMoneyString } from '../common/decimal';
import { resolveRangePair, parsePathId, type ResolvedRange } from '../common/query/query-helpers';
import type { PagedResult } from '../common/pagination';
import { DomainRuleError } from '../domain/errors';
import { validatePaymentAmount } from '../domain/financial';
import { PaymentTransactions } from './payments.transaction';
import {
  PaymentsRepository,
  type PaymentRecord,
  type PaymentWithVisitContextRecord,
} from './payments.repository';
import {
  toPaymentResponse,
  toSubmissionPaymentRow,
  type PaymentMutationDataEnvelope,
  type PaymentSubmissionDataEnvelope,
  type VisitTotals,
} from './payments.types';
import { VisitsRepository } from '../visits/visits.repository';
import type {
  CreatePaymentDto,
  PaymentSplitDto,
  PaymentsListQueryDto,
  UpdatePaymentDto,
} from './payments.dto';

/**
 * Payments business service (FR-PAY-001..009): every write runs through the
 * Phase 02 transaction toolkit (lock visit `FOR UPDATE` → re-read persisted
 * rows → re-validate the balance rule → write), so double submits serialize
 * on the visit row and no corruptions are possible (NFR-SEC-008). Balance
 * violations surface as 422 `PAYMENT_EXCEEDS_BALANCE` with the exact maximal
 * allowed amount in `details` (FR-PAY-008); unknown methods/malformed money
 * never enter a transaction.
 */
@Injectable()
export class PaymentsService {
  constructor(
    private readonly paymentsRepository: PaymentsRepository,
    private readonly visitsRepository: VisitsRepository,
    private readonly paymentTransactions: PaymentTransactions,
  ) {}

  async createForVisit(
    visitIdRaw: string,
    dto: CreatePaymentDto,
  ): Promise<PaymentMutationDataEnvelope | PaymentSubmissionDataEnvelope> {
    const visitId = parsePathId(visitIdRaw, 'VISIT_NOT_FOUND');

    // DR-69 idempotency probe (pre-transaction): a retried submission with the
    // same key replays the ORIGINAL result — never a second charge. The reply
    // shape follows the ORIGINAL submission (portionCount 1 = single envelope).
    if (dto.clientRequestId !== undefined) {
      const replay = await this.paymentsRepository.findSubmissionByKey(dto.clientRequestId);
      if (replay !== null && replay.portionCount === 1) {
        const original = replay.rows[0];
        if (original !== undefined) {
          const visitTotals = await this.freshVisitTotals(replay.visitId);
          return {
            data: toPaymentResponse({
              row: {
                id: BigInt(original.id),
                visitId: BigInt(original.visitId),
                amount: new Prisma.Decimal(original.amount),
                paidAt: original.paidAt,
                createdAt: original.createdAt,
                updatedAt: original.updatedAt,
              },
              methodCode: original.methodCode,
              methodName: original.methodName,
              visitTotals,
            }),
          };
        }
      }
      if (replay !== null) {
        return this.toSubmissionEnvelope(replay);
      }
    }

    // Mixed-split shape exclusivity (DR-68): `methodCode` is the legacy
    // single-method field and may never ride alongside `splits`.
    if (dto.splits !== undefined && dto.methodCode !== undefined) {
      throw new DomainRuleError('PAYMENT_SPLIT_INVALID', {
        reason: 'METHOD_CODE_WITH_SPLITS',
      });
    }

    if (dto.splits !== undefined) {
      return this.createMixedSubmission(visitId, dto);
    }
    return this.createSingle(visitId, dto);
  }

  /** Legacy single-method create — byte-identical contract; keyed submissions
   * also write the PaymentSubmission ledger row (DR-69). */
  private async createSingle(
    visitId: bigint,
    dto: CreatePaymentDto,
  ): Promise<PaymentMutationDataEnvelope | PaymentSubmissionDataEnvelope> {
    // DTO guarantees presence when `splits` is absent.
    const method = await this.resolveMethod(dto.methodCode as string);
    this.assureAmountBounds(dto.amount);
    const paidAt = this.resolvePaidAt(dto.paidAt);

    if (dto.clientRequestId === undefined) {
      const row = await this.paymentTransactions.create({
        visitId,
        amount: dto.amount,
        methodId: method.id,
        paidAt,
      });
      const visitTotals = await this.freshVisitTotals(row.visitId);
      return {
        data: toPaymentResponse({ row, methodCode: method.code, methodName: method.name, visitTotals }),
      };
    }

    const outcome = await this.paymentTransactions.submission({
      visitId,
      clientRequestId: dto.clientRequestId,
      portions: [{ amount: dto.amount, methodId: method.id, paidAt }],
    });
    if (outcome.replayed) {
      const replay = await this.paymentsRepository.findSubmissionByKey(dto.clientRequestId);
      if (replay === null) {
        // Unreachable in practice (the winning submission committed moments ago).
        throw new DomainRuleError('PAYMENT_NOT_FOUND');
      }
      const original = replay.rows[0];
      if (original === undefined) {
        throw new DomainRuleError('PAYMENT_NOT_FOUND');
      }
      const visitTotals = await this.freshVisitTotals(replay.visitId);
      return {
        data: toPaymentResponse({
          row: {
            id: BigInt(original.id),
            visitId: BigInt(original.visitId),
            amount: new Prisma.Decimal(original.amount),
            paidAt: original.paidAt,
            createdAt: original.createdAt,
            updatedAt: original.updatedAt,
          },
          methodCode: original.methodCode,
          methodName: original.methodName,
          visitTotals,
        }),
      };
    }
    const row = outcome.rows[0];
    if (row === undefined) {
      throw new DomainRuleError('PAYMENT_NOT_FOUND');
    }
    const visitTotals = await this.freshVisitTotals(row.visitId);
    return {
      data: toPaymentResponse({ row, methodCode: method.code, methodName: method.name, visitTotals }),
    };
  }

  /** Mixed split (completion DR-68): validate EVERY portion before committing,
   * require Σ portions == transaction amount EXACTLY (scaled-integer compare,
   * no float), enforce the outstanding limit on the total inside the locked
   * transaction, and write all rows atomically — or nothing. */
  private async createMixedSubmission(
    visitId: bigint,
    dto: CreatePaymentDto,
  ): Promise<PaymentSubmissionDataEnvelope> {
    this.assureAmountBounds(dto.amount);
    const total = toDecimal(dto.amount);

    const portions: Array<{
      amount: string;
      methodId: bigint;
      methodCode: string;
      methodName: string;
      paidAt: Date;
    }> = [];
    for (const split of dto.splits as PaymentSplitDto[]) {
      this.assureAmountBounds(split.amount);
      const method = await this.resolveMethod(split.methodCode);
      portions.push({
        amount: split.amount,
        methodId: method.id,
        methodCode: method.code,
        methodName: method.name,
        paidAt: this.resolvePaidAt(split.paidAt),
      });
    }

    const portionsSum = portions.reduce(
      (sum, portion) => sum.plus(toDecimal(portion.amount)),
      new Prisma.Decimal(0),
    );
    if (!portionsSum.equals(total)) {
      throw new DomainRuleError('PAYMENT_SPLIT_SUM_MISMATCH', {
        expected: toMoneyString(total),
        actual: toMoneyString(portionsSum),
      });
    }

    const outcome = await this.paymentTransactions.submission({
      visitId,
      ...(dto.clientRequestId === undefined ? {} : { clientRequestId: dto.clientRequestId }),
      portions: portions.map((portion) => ({
        amount: portion.amount,
        methodId: portion.methodId,
        paidAt: portion.paidAt,
      })),
    });

    if (outcome.replayed) {
      const replay = await this.paymentsRepository.findSubmissionByKey(dto.clientRequestId as string);
      if (replay === null) {
        throw new DomainRuleError('PAYMENT_NOT_FOUND');
      }
      return this.toSubmissionEnvelope(replay);
    }

    const visitTotals = await this.freshVisitTotals(visitId);
    return {
      data: {
        submissionId: outcome.submissionId === null ? null : outcome.submissionId.toString(),
        payments: outcome.rows.map((row, index) => {
          const portion = portions[index];
          if (portion === undefined) {
            throw new DomainRuleError('PAYMENT_SPLIT_INVALID');
          }
          return toSubmissionPaymentRow({
            row,
            methodCode: portion.methodCode,
            methodName: portion.methodName,
          });
        }),
        visitTotals,
      },
    };
  }

  /** DR-69 replay envelope: the ORIGINAL rows in submission order + fresh totals. */
  private async toSubmissionEnvelope(replay: {
    submissionId: bigint;
    visitId: bigint;
    portionCount: number;
    rows: PaymentRecord[];
  }): Promise<PaymentSubmissionDataEnvelope> {
    const visitTotals = await this.freshVisitTotals(replay.visitId);
    return {
      data: {
        submissionId: replay.submissionId.toString(),
        payments: replay.rows.map((row) => ({
          id: row.id,
          visitId: row.visitId,
          amount: row.amount,
          paidAt: row.paidAt,
          methodCode: row.methodCode,
          methodName: row.methodName,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
        })),
        visitTotals,
      },
    };
  }

  async listForVisit(visitIdRaw: string): Promise<{ data: PaymentRecord[] }> {
    const visitId = parsePathId(visitIdRaw, 'VISIT_NOT_FOUND');
    if (!(await this.visitsRepository.exists(visitId))) {
      throw new DomainRuleError('VISIT_NOT_FOUND', { visitId: visitId.toString() });
    }
    const rows = await this.paymentsRepository.listByVisit(visitId);
    return { data: rows };
  }

  async listRange(dto: PaymentsListQueryDto): Promise<PagedResult<PaymentWithVisitContextRecord>> {
    const range: ResolvedRange = resolveRangePair(dto.from, dto.to);
    return this.paymentsRepository.listByPaidAtRange({
      paidAtFrom: range.from,
      paidAtToExclusive: range.toExclusive,
      page: dto.page,
      pageSize: dto.pageSize,
    });
  }

  async update(paymentIdRaw: string, dto: UpdatePaymentDto): Promise<PaymentMutationDataEnvelope> {
    const paymentId = parsePathId(paymentIdRaw, 'PAYMENT_NOT_FOUND');
    const paidAt = dto.paidAt === undefined ? undefined : this.resolvePaidAt(dto.paidAt);
    if (dto.amount !== undefined) {
      this.assureAmountBounds(dto.amount);
    }
    const method = dto.methodCode === undefined ? undefined : await this.resolveMethod(dto.methodCode);

    const row = await this.paymentTransactions.edit({
      paymentId,
      newAmount: dto.amount,
      newPaidAt: paidAt,
      newMethodId: method?.id,
    });
    // Response shows the PERSISTED method (partial edits keep the previous one).
    const persistedMethod = await this.paymentsRepository.findById(row.id);
    if (persistedMethod === null) {
      throw new DomainRuleError('PAYMENT_NOT_FOUND', { paymentId: row.id.toString() });
    }
    const visitTotals = await this.freshVisitTotals(row.visitId);
    return {
      data: toPaymentResponse({
        row,
        methodCode: persistedMethod.methodCode,
        methodName: persistedMethod.methodName,
        visitTotals,
      }),
    };
  }

  async remove(paymentIdRaw: string): Promise<void> {
    await this.paymentTransactions.delete(parsePathId(paymentIdRaw, 'PAYMENT_NOT_FOUND'));
  }

  /** DR-07 rev: methods are referenced by their stable code (never free text). */
  private async resolveMethod(methodCode: string): Promise<{ id: bigint; code: string; name: string }> {
    const method = await this.paymentsRepository.findMethodByCode(methodCode);
    if (method === null) {
      throw new DomainRuleError('PAYMENT_METHOD_NOT_FOUND', { methodCode });
    }
    return method;
  }

  private resolvePaidAt(raw: string | undefined): Date {
    const instant = raw === undefined ? new Date() : parseInstantStrict(raw);
    if (instant === null) {
      throw new DomainRuleError('INVALID_INSTANT');
    }
    if (instant.getTime() > Date.now()) {
      throw new DomainRuleError('PAID_AT_FUTURE', { submitted: instant.toISOString() });
    }
    return instant;
  }

  /** Fresh, persisted-derived totals after a mutation (FR-PAY-001/008). */
  private async freshVisitTotals(visitId: bigint): Promise<VisitTotals> {
    const aggregate = await this.visitsRepository.findAggregate(visitId);
    if (aggregate === null) {
      throw new DomainRuleError('VISIT_NOT_FOUND', { visitId: visitId.toString() });
    }
    return aggregate.totals;
  }

  /**
   * DR-06 money bound (SRS FR-PAY-008): a payment amount is strictly > 0 and
   * ≤ the single-money maximum. The balance rule itself re-validates inside the
   * transaction; these bounds never enter one (reject, never clamp).
   */
  private assureAmountBounds(raw: string): void {
    const violation = validatePaymentAmount(raw);
    if (violation !== null) {
      throw new DomainRuleError(violation);
    }
  }
}
