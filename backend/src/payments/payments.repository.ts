import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { idToString, toMoneyString } from '../common/decimal';
import { buildPageMeta, normalizePagination, type PagedResult } from '../common/pagination';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Payments repository (Phase 02 — TASK §4.5): thin Prisma wrappers for the
 * payments query layer. Per SRS §1.4 payments always reference a persisted
 * payment-method record (never free text, DR-07 rev); payment timestamps
 * (`paidAt`) are independent from visit dates and never conflated.
 *
 * Writes (create/edit/delete) are transaction-validated in
 * `payments.transaction.ts`; this repository exposes the read/aggregation
 * helpers used both by Phase 03 services and the cross-check tests.
 */

export interface PaymentRecord {
  id: string;
  visitId: string;
  /** Exact money string (DR-14). */
  amount: string;
  paidAt: Date;
  /** Payment method snapshot: stable code + operator label (DR-07 rev). */
  methodCode: string;
  methodName: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface PaymentWithVisitContextRecord extends PaymentRecord {
  customerId: string;
  customerName: string;
  customerPhone: string;
  visitAt: Date;
}

export interface PaymentRangeParams {
  /** Absolute instant — inclusive lower bound (`>= from`) (FR-SEARCH-004 groundwork). */
  paidAtFrom?: Date | null;
  /** Absolute instant — EXCLUSIVE upper bound (`< toExclusive`). Callers pass the
   * next local day's 00:00:00.000 (`localDayBounds(date).endExclusive`) so the SRS
   * inclusive "≤ 23:59:59.999999 (local)" top is expressed exactly at microsecond
   * precision (JS Dates carry ms only — see common/datetime). */
  paidAtToExclusive?: Date | null;
  page?: number | string;
  pageSize?: number | string;
}

const paymentInclude = {
  method: { select: { code: true, name: true } },
} as const;

function toPaymentRecord(row: Prisma.PaymentGetPayload<{ include: typeof paymentInclude }>): PaymentRecord {
  return {
    id: idToString(row.id),
    visitId: idToString(row.visitId),
    amount: toMoneyString(row.amount),
    paidAt: row.paidAt,
    methodCode: row.method.code,
    methodName: row.method.name,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

@Injectable()
export class PaymentsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** All payments of one visit, newest first (FR-PAY-004). */
  async listByVisit(visitId: bigint): Promise<PaymentRecord[]> {
    const rows = await this.prisma.payment.findMany({
      where: { visitId },
      include: paymentInclude,
      orderBy: [{ paidAt: 'desc' }, { id: 'desc' }],
    });
    return rows.map(toPaymentRecord);
  }

  /** Payment-method lookup by the stable reference code (DR-07 rev; missing → 422 in the service). */
  async findMethodByCode(code: string): Promise<{ id: bigint; code: string; name: string } | null> {
    const method = await this.prisma.paymentMethod.findUnique({
      where: { code },
      select: { id: true, code: true, name: true },
    });
    return method === null ? null : { id: method.id, code: method.code, name: method.name };
  }

  /**
   * DR-69 replay probe: the submission ledger row for an idempotency key with
   * its payment rows (id ASC = submission order, each with its method). Null
   * when no submission ever used the key.
   */
  async findSubmissionByKey(
    clientRequestId: string,
  ): Promise<{ submissionId: bigint; visitId: bigint; portionCount: number; rows: PaymentRecord[] } | null> {
    const submission = await this.prisma.paymentSubmission.findUnique({
      where: { clientRequestId },
      select: { id: true, visitId: true, portionCount: true },
    });
    if (submission === null) {
      return null;
    }
    const rows = await this.prisma.payment.findMany({
      where: { submissionId: submission.id },
      include: paymentInclude,
      orderBy: [{ id: 'asc' }],
    });
    return {
      submissionId: submission.id,
      visitId: submission.visitId,
      portionCount: submission.portionCount,
      rows: rows.map(toPaymentRecord),
    };
  }

  /** Single payment with its method reference (unknown id → null → 404). */
  async findById(paymentId: bigint): Promise<PaymentRecord | null> {
    const row = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: paymentInclude,
    });
    return row === null ? null : toPaymentRecord(row);
  }

  /**
   * Paged payments filtered by paidAt range (FR-SEARCH-004 / FR-REPORT-004
   * groundwork): joined visit + customer context, newest first.
   */
  async listByPaidAtRange(params: PaymentRangeParams): Promise<PagedResult<PaymentWithVisitContextRecord>> {
    const { page, pageSize, skip, take } = normalizePagination(params);
    const where: Prisma.PaymentWhereInput = {
      paidAt: {
        ...(params.paidAtFrom ? { gte: params.paidAtFrom } : {}),
        ...(params.paidAtToExclusive ? { lt: params.paidAtToExclusive } : {}),
      },
    };

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.payment.findMany({
        where,
        include: {
          method: { select: { code: true, name: true } },
          visit: { include: { customer: { select: { id: true, name: true, phone: true } } } },
        },
        orderBy: [{ paidAt: 'desc' }, { id: 'desc' }],
        skip,
        take,
      }),
      this.prisma.payment.count({ where }),
    ]);

    return {
      rows: rows.map((row) => ({
        ...toPaymentRecord(row),
        visitAt: row.visit.visitAt,
        customerId: idToString(row.visit.customer.id),
        customerName: row.visit.customer.name,
        customerPhone: row.visit.customer.phone,
      })),
      meta: buildPageMeta(total, { page, pageSize }),
    };
  }

  /**
   * Σ payments of one visit via a persisted aggregate (single SUM query) —
   * the cross-check counterpart of the domain `paidSum` helper (FR-PAY-007).
   */
  async sumByVisit(visitId: bigint): Promise<Prisma.Decimal | null> {
    const aggregate = await this.prisma.payment.aggregate({
      where: { visitId },
      _sum: { amount: true },
    });
    return aggregate._sum.amount;
  }

  /**
   * Σ payment amounts whose `paidAt ∈ [from, toExclusive)` (collections report
   * groundwork, FR-REPORT-004) via a persisted aggregate. `toExclusive` is the
   * next local day's 00:00:00.000 bound (see `PaymentRangeParams`).
   */
  async sumByPaidAtRange(from?: Date | null, toExclusive?: Date | null): Promise<Prisma.Decimal | null> {
    const aggregate = await this.prisma.payment.aggregate({
      where: { paidAt: { ...(from ? { gte: from } : {}), ...(toExclusive ? { lt: toExclusive } : {}) } },
      _sum: { amount: true },
    });
    return aggregate._sum.amount;
  }

  /** Payments of visits whose `visitAt ∈ [from, toExclusive)` (visit-axis aggregate groundwork, FR-REPORT-001). */
  async sumForVisitsInRange(
    visitAtFrom?: Date | null,
    visitAtToExclusive?: Date | null,
  ): Promise<Prisma.Decimal | null> {
    const aggregate = await this.prisma.payment.aggregate({
      where: {
        visit: {
          visitAt: {
            ...(visitAtFrom ? { gte: visitAtFrom } : {}),
            ...(visitAtToExclusive ? { lt: visitAtToExclusive } : {}),
          },
        },
      },
      _sum: { amount: true },
    });
    return aggregate._sum.amount;
  }
}
