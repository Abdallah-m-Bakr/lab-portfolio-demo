import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { idToString, toMoneyString } from '../common/decimal';
import { buildPageMeta, normalizePagination, type PagedResult } from '../common/pagination';
import { ReportsRepository } from '../reports/reports.repository';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Customers repository (Phase 02 — TASK §4.5): thin Prisma wrappers over the
 * query layer. No HTTP DTOs, no business rules (Phase 03 owns services) —
 * just typed queries, includes/aggregates, and DTO-free record mappers.
 *
 * Conventions baked in here (SRS §1.4):
 * - search is a case-insensitive substring match on name OR phone (FR-CUST-006,
 *   DECISIONS DR-15) — `mode: 'insensitive'` keeps it in the Prisma query, no
 *   raw SQL, no concatenation (NFR-SEC-002);
 * - NO uniqueness on name/phone (FR-CUST-004, BR-02/BR-04);
 * - pagination via the §1.4 clamping util; the paged read batches
 *   `findMany`+`count` in one round-trip so query count stays constant
 *   regardless of page size (NFR-PERF-002 / A-10).
 */

/** DTO-free customer record (IDs as strings per DR-11; dates as instants). */
export interface CustomerRecord {
  id: string;
  name: string;
  phone: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface CustomerListParams {
  /** Free-text query: case-insensitive contains on name OR phone. */
  q?: string | null;
  page?: number | string;
  pageSize?: number | string;
}

function toCustomerRecord(row: Prisma.CustomerGetPayload<Record<string, never>>): CustomerRecord {
  return {
    id: idToString(row.id),
    name: row.name,
    phone: row.phone,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

@Injectable()
export class CustomersRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reportsRepository: ReportsRepository,
  ) {}

  /** Paged customer list/search (FR-CUST-006 groundwork; empty q = unfiltered). */
  async list(params: CustomerListParams): Promise<PagedResult<CustomerRecord>> {
    const { page, pageSize, skip, take } = normalizePagination(params);
    const query = params.q?.trim() ?? '';
    const where: Prisma.CustomerWhereInput =
      query.length > 0
        ? {
            OR: [
              { name: { contains: query, mode: 'insensitive' } },
              { phone: { contains: query, mode: 'insensitive' } },
            ],
          }
        : {};

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.customer.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take,
      }),
      this.prisma.customer.count({ where }),
    ]);

    return { rows: rows.map(toCustomerRecord), meta: buildPageMeta(total, { page, pageSize }) };
  }

  /** Single customer by ID (unknown → null; Phase 03 maps to 404). */
  async findById(id: bigint): Promise<CustomerRecord | null> {
    const row = await this.prisma.customer.findUnique({ where: { id } });
    return row === null ? null : toCustomerRecord(row);
  }

  /** Customers whose phone matches exactly (FR-CUST-005 duplicate-hint groundwork). */
  async findByPhone(phone: string): Promise<CustomerRecord[]> {
    const rows = await this.prisma.customer.findMany({ where: { phone }, orderBy: { id: 'asc' } });
    return rows.map(toCustomerRecord);
  }

  /** Cross-check helper: how many visits does a customer have (FR-CUST-002/008 groundwork). */
  async countVisitsOf(customerId: bigint): Promise<number> {
    return this.prisma.visit.count({ where: { customerId } });
  }

  /** Creates a customer row (name/phone are caller-validated; no uniqueness — FR-CUST-004). */
  async create(input: { name: string; phone: string }): Promise<CustomerRecord> {
    const row = await this.prisma.customer.create({ data: { name: input.name, phone: input.phone } });
    return toCustomerRecord(row);
  }

  /** Single-field-or-pair atomic update (FR-CUST-003); unknown id → null (service → 404). */
  async update(id: bigint, input: { name?: string; phone?: string }): Promise<CustomerRecord | null> {
    const existing = await this.prisma.customer.findUnique({ where: { id } });
    if (existing === null) {
      return null;
    }
    const row = await this.prisma.customer.update({
      where: { id },
      data: {
        ...(input.name === undefined ? {} : { name: input.name }),
        ...(input.phone === undefined ? {} : { phone: input.phone }),
      },
    });
    return toCustomerRecord(row);
  }

  /**
   * Deletes a visit-less customer row. The FK restrict remains the backstop:
   * if a visit appears between the service pre-check and the delete, Prisma
   * raises P2003 which the filter maps to 409 (never a silent cascade).
   */
  async delete(id: bigint): Promise<void> {
    await this.prisma.customer.delete({ where: { id } });
  }

  /**
   * Derived financial summary (FR-CUST-002 + wave DR-52): visit count plus
   * the exact authoritative figures across the customer's visits — billed =
   * manualTotal ?? Σ priced items; settled = Σ VisitAdjustment; outstanding =
   * billed − paid − settled, all from the SAME engine as the reports (the
   * customer detail can never disagree with the reports).
   */
  async financialSummary(customerId: bigint): Promise<{
    visitCount: number;
    totalBilled: string;
    totalPaid: string;
    totalSettled: string;
    totalOutstanding: string;
  } | null> {
    const summary = await this.reportsRepository.customerFinancialSummary(customerId);
    if (summary === null) {
      return null;
    }
    return {
      visitCount: summary.visitCount,
      totalBilled: toMoneyString(summary.totalBilled),
      totalPaid: toMoneyString(summary.totalPaid),
      totalSettled: toMoneyString(summary.totalSettled),
      totalOutstanding: toMoneyString(summary.totalOutstanding),
    };
  }
}
