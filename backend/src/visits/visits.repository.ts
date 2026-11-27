import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { idToString, toMoneyString } from '../common/decimal';
import { buildPageMeta, normalizePagination, type PagedResult } from '../common/pagination';
import { paidSum, resolveVisitTotal } from '../domain/financial';
import { PrismaService } from '../prisma/prisma.service';
import { parseAnalysisTerms, parseAnalysisTermsLoose } from './analysis-terms';

/**
 * Visits repository (Phase 02 — TASK §4.5): thin Prisma wrappers exposing the
 * visit aggregate (customer + analysis line items + payments) with derived
 * totals computed through the pure domain helpers (FR-VISIT-006/FR-PAY-007).
 *
 * Query-shape rules (NFR-PERF-002 / A-10): every list/read performs a fixed
 * number of Prisma queries (paged findMany + count, includes batched) so the
 * query count stays constant regardless of result size — verified by the
 * instrumentation tests against the integration DB.
 *
 * Filters follow SRS §1.4/FR-SEARCH-003/005 groundwork: absolute instants for
 * visitAt bounds — `visitAtFrom` applies `>= from` and `visitAtToExclusive`
 * applies `< toExclusive`, where the caller passes the *next local day's
 * 00:00:00.000* as the upper bound. That exclusive form is exactly equivalent
 * to the SRS inclusive `<= 23:59:59.999999 (local)` upper bound while staying
 * representable in JavaScript Dates (JS has ms precision; `timestamptz(6)`
 * has microseconds — see `common/datetime.ts` localDayBounds).
 */

export interface VisitLineItemRecord {
  id: string;
  name: string;
  /** Exact money string (DR-14) — `null` for an unpriced item (never 0, DR-53). */
  price: string | null;
}

export interface VisitPaymentRecord {
  id: string;
  /** Exact money string (DR-14). */
  amount: string;
  paidAt: Date;
  /** Payment method snapshot: stable code + operator label (DR-07 rev). */
  methodCode: string;
  methodName: string;
}

/** Wave DR-52: an operator-approved outstanding reduction (never a payment). */
export interface VisitAdjustmentRecord {
  id: string;
  /** Exact money string (DR-14). */
  amount: string;
  note: string | null;
  createdAt: Date;
}

export interface VisitFinancialTotals {
  /** Authoritative visit total (manual ?? Σ priced items), exact money string. */
  visitTotal: string;
  /** 'manual' when an approved manual total is set; 'items' when derived from prices. */
  totalSource: 'manual' | 'items';
  /** 'partial' when items exist unpriced AND no manual total — the Σ excludes unpriced rows. */
  totalState: 'complete' | 'partial';
  /** Σ payment amounts, exact money string. */
  paid: string;
  /** Σ settlement (VisitAdjustment) amounts, exact money string. */
  settled: string;
  /** visitTotal − paid − settled, exact money string. */
  outstanding: string;
}

export interface VisitRecord {
  id: string;
  visitAt: Date;
  customerId: string;
  customerName: string;
  customerPhone: string;
  /** Wave DR-51: per-visit operational fields (never customer-file fields). */
  doctorName: string | null;
  /** Age components: years (legacy column) + optional sub-units (NULL on
   * legacy rows and years-only edits). */
  patientAge: number | null;
  patientAgeMonths: number | null;
  patientAgeDays: number | null;
  /** Stable machine code 'male' | 'female' (NULL on legacy rows). */
  gender: 'male' | 'female' | null;
  createdAt: Date;
  updatedAt: Date;
  totals: VisitFinancialTotals;
}

export interface VisitListItemRecord extends VisitRecord {
  /** Number of line items (FR-CUST-007 display groundwork). */
  lineItemCount: number;
  /** Number of payments (FR-CUST-007 display groundwork). */
  paymentCount: number;
  /**
   * The visit's analysis names as stored (Phase 07 — FR-REPORT-001/002: the
   * visits-in-period report presents each visit's analysis summary; the rows
   * already carry the full lineItems for the derived totals, so this costs
   * nothing extra server-side).
   */
  analysisNames: string[];
  /**
   * The visit's line items — name + exact money string per item (null when
   * deliberately unpriced, DR-53). Added so list surfaces (home recent-visits
   * table) can show WHICH analyses ran and their financial values straight
   * from the server rows — no client-side join, nothing invented (DR-14).
   */
  lineItems: Array<{ name: string; price: string | null }>;
}

export interface VisitAggregateRecord extends VisitRecord {
  customer: { id: string; name: string; phone: string };
  lineItems: VisitLineItemRecord[];
  payments: VisitPaymentRecord[];
  /** Newest-first settlements ledger (wave DR-52). */
  adjustments: VisitAdjustmentRecord[];
}

/** Analysis(line-item) search row joined to its visit + customer (FR-SEARCH-002). */
export interface LineItemSearchRecord {
  id: string;
  name: string;
  /** Exact money string of THIS item (DR-14) — null when unpriced (DR-53). */
  price: string | null;
  visit: {
    id: string;
    visitAt: Date;
    customer: { id: string; name: string; phone: string };
    /** The visit's FULL financial state (all items / all payments / settlements). */
    totals: VisitFinancialTotals;
  };
}

/**
 * Whole-filter-set aggregate of the /analyses search (Phase 07 — A-03; wave
 * DR-53): `matchingItems` is the count over EVERY matched row (same as
 * `meta.total`), `priceTotal` is the exact Σ price over the PRICED matched
 * rows, and `unpricedItems` counts matched rows with no price (they are
 * excluded from the Σ, never silently 0).
 */
export interface LineItemSearchTotals {
  matchingItems: number;
  priceTotal: string;
  unpricedItems: number;
}

export interface VisitListParams {
  customerId?: bigint | null;
  /** Absolute instant — inclusive lower bound (`>= from`). */
  visitAtFrom?: Date | null;
  /** Absolute instant — EXCLUSIVE upper bound (`< toExclusive`). Callers pass the
   * next local day's 00:00:00.000 (`localDayBounds(date).endExclusive`) so the
   * SRS inclusive "≤ 23:59:59.999999 (local)" top is expressed exactly at
   * microsecond precision (JS Dates carry ms only — see common/datetime). */
  visitAtToExclusive?: Date | null;
  /**
   * Parsed analysis-name terms (FR-SEARCH-002 + the visits-table multi-search
   * wave): ONE term keeps the case-insensitive contains behavior; N>1 terms
   * require the visit to hold at least one line item per EVERY term (AND) —
   * a visit with only some of the names never qualifies. Empty/absent list →
   * unfiltered.
   */
  analysisTerms?: string[] | null;
  page?: number | string;
  pageSize?: number | string;
}

type VisitRowWithRelations = Prisma.VisitGetPayload<{
  include: {
    customer: { select: { id: true; name: true; phone: true } };
    lineItems: true;
    payments: true;
    adjustments: true;
  };
}>;

function totalsOfRow(row: {
  manualTotal: Prisma.Decimal | null;
  lineItems: Array<{ price: Prisma.Decimal | null }>;
  payments: Array<{ amount: Prisma.Decimal }>;
  adjustments?: Array<{ amount: Prisma.Decimal }>;
}): VisitFinancialTotals {
  const resolved = resolveVisitTotal({
    items: row.lineItems.map((item) => ({ price: item.price })),
    manualTotal: row.manualTotal,
    manualTotalIsSet: row.manualTotal !== null,
  });
  const paid = paidSum(row.payments.map((payment) => ({ amount: payment.amount })));
  const settled = paidSum((row.adjustments ?? []).map((entry) => ({ amount: entry.amount })));
  return {
    visitTotal: toMoneyString(resolved.total),
    totalSource: resolved.totalSource,
    totalState: resolved.totalState,
    paid: toMoneyString(paid),
    settled: toMoneyString(settled),
    outstanding: toMoneyString(resolved.total.minus(paid).minus(settled)),
  };
}

function toVisitRecord(row: VisitRowWithRelations): VisitRecord {
  return {
    id: idToString(row.id),
    visitAt: row.visitAt,
    customerId: idToString(row.customerId),
    customerName: row.customer.name,
    customerPhone: row.customer.phone,
    doctorName: row.doctorName,
    patientAge: row.patientAge,
    patientAgeMonths: row.patientAgeMonths,
    patientAgeDays: row.patientAgeDays,
    gender: row.gender === 'male' || row.gender === 'female' ? row.gender : null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    totals: totalsOfRow(row),
  };
}

/** The ONE list-item mapping (page rows and search-reuse rows share it). */
function toListItemRecord(row: VisitRowWithRelations): VisitListItemRecord {
  return {
    ...toVisitRecord(row),
    lineItemCount: row.lineItems.length,
    paymentCount: row.payments.length,
    analysisNames: row.lineItems.map((item) => item.name),
    lineItems: row.lineItems.map((item) => ({
      name: item.name,
      price: item.price === null ? null : toMoneyString(item.price),
    })),
  };
}

/** Same include `list()` uses — the shared include keeps the reuse honest. */
const LIST_INCLUDE = {
  customer: { select: { id: true, name: true, phone: true } },
  lineItems: true,
  payments: true,
  adjustments: true,
} satisfies Prisma.VisitInclude;

@Injectable()
export class VisitsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Paged, filtered visit list with customer + financial summary per row (FR-VISIT-009 list view).
   * Multi-analysis search (the parsed term list): N>1 terms are an AND over the
   * visit's line items — the row set stays ONE row per visit (never per item),
   * so a visit matching only some of the requested analyses is excluded. */
  async list(params: VisitListParams): Promise<PagedResult<VisitListItemRecord>> {
    const { page, pageSize, skip, take } = normalizePagination(params);
    const analysisTerms = (params.analysisTerms ?? [])
      .map((term) => term.trim())
      .filter((term) => term.length > 0);
    const where: Prisma.VisitWhereInput = {
      customerId: params.customerId ?? undefined,
      visitAt: {
        ...(params.visitAtFrom ? { gte: params.visitAtFrom } : {}),
        ...(params.visitAtToExclusive ? { lt: params.visitAtToExclusive } : {}),
      },
      ...(analysisTerms.length === 1
        ? // One term: the plain contains probe (exact prior behavior).
          { lineItems: { some: { name: { contains: analysisTerms[0], mode: 'insensitive' } } } }
        : analysisTerms.length > 1
          ? // N terms: one `some` probe per term, ANDed at the visit level —
            // the visit must hold at least one item per EVERY term.
            {
                AND: analysisTerms.map((term) => ({
                  lineItems: { some: { name: { contains: term, mode: 'insensitive' } } },
                })),
              }
          : {}),
    };

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.visit.findMany({
        where,
        include: LIST_INCLUDE,
        orderBy: [{ visitAt: 'desc' }, { id: 'desc' }],
        skip,
        take,
      }),
      this.prisma.visit.count({ where }),
    ]);

    return {
      rows: rows.map(toListItemRecord),
      meta: buildPageMeta(total, { page, pageSize }),
    };
  }

  /**
   * Search-reuse (search-completion wave): full list-item rows for KNOWN ids
   * (bounded by the search probe first), returned in the caller's order.
   * The same include + mapping as `list()` — one shapes the table everywhere.
   */
  async listByIds(ids: bigint[]): Promise<VisitListItemRecord[]> {
    if (ids.length === 0) {
      return [];
    }
    const rows = await this.prisma.visit.findMany({
      where: { id: { in: ids } },
      include: LIST_INCLUDE,
    });
    const byId = new Map<bigint, VisitRowWithRelations>(rows.map((row) => [row.id, row]));
    return ids.flatMap((id) => {
      const row = byId.get(id);
      return row === undefined ? [] : [toListItemRecord(row)];
    });
  }

  /** Full visit aggregate (customer, line items, payments and the settlements
   * ledger newest-first) — FR-VISIT-009 + wave DR-52. */
  async findAggregate(visitId: bigint): Promise<VisitAggregateRecord | null> {
    const row = await this.prisma.visit.findUnique({
      where: { id: visitId },
      include: {
        customer: { select: { id: true, name: true, phone: true } },
        lineItems: true,
        payments: {
          include: { method: { select: { code: true, name: true } } },
          orderBy: [{ paidAt: 'desc' }, { id: 'desc' }],
        },
        adjustments: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] },
      },
    });
    if (row === null) {
      return null;
    }
    return {
      ...toVisitRecord(row),
      customer: { id: idToString(row.customer.id), name: row.customer.name, phone: row.customer.phone },
      lineItems: row.lineItems.map((item) => ({
        id: idToString(item.id),
        name: item.name,
        price: item.price === null ? null : toMoneyString(item.price),
      })),
      payments: row.payments.map((payment) => ({
        id: idToString(payment.id),
        amount: toMoneyString(payment.amount),
        paidAt: payment.paidAt,
        methodCode: payment.method.code,
        methodName: payment.method.name,
      })),
      adjustments: row.adjustments.map((entry) => ({
        id: idToString(entry.id),
        amount: toMoneyString(entry.amount),
        note: entry.note,
        createdAt: entry.createdAt,
      })),
    };
  }

  /**
   * Cross-check helper for delete flows (FR-CUST-008/FR-VISIT-007 groundwork):
   * the visit's payment count, read from persisted rows.
   */
  async countPaymentsOf(visitId: bigint): Promise<number> {
    return this.prisma.payment.count({ where: { visitId } });
  }

  /** Wave DR-52: the visit's settlement count (restrict-first delete rule). */
  async countAdjustmentsOf(visitId: bigint): Promise<number> {
    return this.prisma.visitAdjustment.count({ where: { visitId } });
  }

  /** Wave FR-UX-008: idempotency probe — aggregated by the create response. */
  async findByClientRequestId(clientRequestId: string): Promise<VisitAggregateRecord | null> {
    const visitId = await this.prisma.visit.findUnique({
      where: { clientRequestId },
      select: { id: true },
    });
    return visitId === null ? null : this.findAggregate(visitId.id);
  }

  /** Existence probe for path-addressed visits (unknown → 404 in the service). */
  async exists(visitId: bigint): Promise<boolean> {
    const row = await this.prisma.visit.findUnique({ where: { id: visitId }, select: { id: true } });
    return row !== null;
  }

  /**
   * Deletes a visit row; line items cascade via the schema, payments RESTRICT
   * (the service pre-checks and the FK remains the backstop → P2003 → 409).
   */
  async delete(visitId: bigint): Promise<void> {
    await this.prisma.visit.delete({ where: { id: visitId } });
  }

  /**
   * Analysis(line-item) search joined to visit/customer context (FR-SEARCH-002
   * groundwork; the PAGE-1 presentation lands in Phase 07): rows are line
   * items filtered by name contains + visitAt range. Multi-analysis search
   * (the « - » separator, `analysis-terms.ts`) widens the row filter to ANY
   * of the typed terms while requiring the visits to hold ALL of them; a
   * TIGHT dash (no spaces, `cbc-urine`) retries once on zero results.
   *
   * Batched shape (NFR-PERF-002): (1) one transaction with the filtered paged
   * findMany + count + same-filtered Σprice aggregate, (2) one batched
   * visit+relation read for the page's VisitIds — four queries total, constant
   * for any page size.
   *
   * `totals` (Phase 07, A-03/FR-REPORT-003): the whole-filter-set number of
   * matched items and Σ price — computed SERVER-side over ALL matching rows,
   * so the UI never sums money client-side; identical filter set as the rows,
   * matching the `/reports/outstanding` totals semantics.
   */
  async listLineItems(params: {
    name?: string | null;
    visitAtFrom?: Date | null;
    visitAtToExclusive?: Date | null;
    page?: number | string;
    pageSize?: number | string;
  }): Promise<PagedResult<LineItemSearchRecord> & { totals: LineItemSearchTotals }> {
    const { page, pageSize, skip, take } = normalizePagination(params);
    // Multi-analysis search (FR-SEARCH-002 extension): the query may name
    // SEVERAL analyses separated by « - ». One term keeps the exact contains
    // semantics; N>1 terms require the VISIT to hold ALL of them (AND) while
    // the rows are the qualifying visits' items that match ANY of the terms
    // (each matched analysis occurrence stays one row with its own price, so
    // the totals/count semantics are unchanged). No-name → unfiltered.
    const nameQuery = params.name?.trim() ?? '';
    const terms = parseAnalysisTerms(nameQuery);

    /** Rows match ANY term; the visit must hold at least one item per EVERY
     * term (AND) — a visit with only some of the names never qualifies. */
    const whereFor = (termsList: string[]): Prisma.AnalysisLineItemWhereInput => ({
      ...(termsList.length === 1
        ? { name: { contains: termsList[0], mode: 'insensitive' } }
        : termsList.length > 1
          ? { OR: termsList.map((term) => ({ name: { contains: term, mode: 'insensitive' } })) }
          : {}),
      visit: {
        visitAt: {
          ...(params.visitAtFrom ? { gte: params.visitAtFrom } : {}),
          ...(params.visitAtToExclusive ? { lt: params.visitAtToExclusive } : {}),
        },
        ...(termsList.length > 1
          ? {
              AND: termsList.map((term) => ({
                lineItems: { some: { name: { contains: term, mode: 'insensitive' } } },
              })),
            }
          : {}),
      },
    });

    const transact = (termsList: string[]) =>
      this.prisma.$transaction([
        this.prisma.analysisLineItem.findMany({
          where: whereFor(termsList),
          select: { id: true, name: true, price: true, visitId: true },
          orderBy: [{ visit: { visitAt: 'desc' } }, { visitId: 'desc' }, { id: 'desc' }],
          skip,
          take,
        }),
        this.prisma.analysisLineItem.count({ where: whereFor(termsList) }),
        this.prisma.analysisLineItem.aggregate({
          where: whereFor(termsList),
          _sum: { price: true },
        }),
        this.prisma.analysisLineItem.count({
          where: { ...whereFor(termsList), price: null },
        }),
      ]);

    let [itemRows, total, priceAggregate, unpricedCount] = await transact(terms);
    // Tolerant tight-dash attempt (2026-10-28 operator note): text typed with
    // the natural convention (no spaces, `cbc-urine`) keeps its documented
    // pass-through as one contains term — which legitimately matches nothing —
    // so retry ONCE with the loose dash-split terms (same AND semantics).
    // Strict-spaced hits are never overwritten (this runs only on zero), an
    // identical parse is skipped (no redundant query), and the whole-string
    // escape below stays last.
    if (total === 0 && nameQuery.length > 0) {
      const looseTerms = parseAnalysisTermsLoose(nameQuery);
      if (looseTerms.join('\u0001') !== terms.join('\u0001')) {
        [itemRows, total, priceAggregate, unpricedCount] = await transact(looseTerms);
      }
    }
    // Separator-escape fallback: terms that match NO visit degrade to the
    // honest whole-string contains probe — a stored name that happens to
    // carry « - » (or any literal typo) still finds its rows; correct
    // multi-term hits are never overwritten (the fallback runs only on zero).
    if (terms.length > 1 && total === 0 && nameQuery.length > 0) {
      [itemRows, total, priceAggregate, unpricedCount] = await transact([nameQuery]);
    }

    const pageVisitIds = [...new Set(itemRows.map((row) => row.visitId))];
    const visitRows =
      pageVisitIds.length === 0
        ? []
        : await this.prisma.visit.findMany({
            where: { id: { in: pageVisitIds } },
            include: {
              customer: { select: { id: true, name: true, phone: true } },
              lineItems: true,
              payments: true,
              adjustments: true,
            },
          });
    const visitById = new Map(visitRows.map((row) => [row.id, row]));

    return {
      rows: itemRows.flatMap((item) => {
        const visitRow = visitById.get(item.visitId);
        if (visitRow === undefined) {
          return [];
        }
        return [
          {
            id: idToString(item.id),
            name: item.name,
            price: item.price === null ? null : toMoneyString(item.price),
            visit: {
              id: idToString(visitRow.id),
              visitAt: visitRow.visitAt,
              customer: {
                id: idToString(visitRow.customer.id),
                name: visitRow.customer.name,
                phone: visitRow.customer.phone,
              },
              totals: totalsOfRow(visitRow),
            },
          },
        ];
      }),
      meta: buildPageMeta(total, { page, pageSize }),
      totals: {
        matchingItems: total,
        priceTotal: priceAggregate._sum.price === null ? '0.00' : toMoneyString(priceAggregate._sum.price),
        unpricedItems: unpricedCount,
      },
    };
  }

  /**
   * Visit-axis period aggregates (FR-REPORT-001 groundwork + wave DR-52):
   * visit count and Σbilled over the visits whose `visitAt` is in the window,
   * where each visit bills `manualTotal ?? Σ priced items` (unpriced items
   * never count as 0; SQL `SUM` skips NULL prices for the per-visit item sum —
   * exactly the DR-53 rule). One batched raw-SQL round-trip, constant size.
   */
  async aggregateInWindow(
    visitAtFrom?: Date | null,
    visitAtToExclusive?: Date | null,
  ): Promise<{ visitCount: number; billed: Prisma.Decimal }> {
    const bounds = Prisma.sql`
      WHERE v."visitAt" >= ${visitAtFrom ?? new Date(0)}
        AND v."visitAt" < ${visitAtToExclusive ?? new Date('9999-12-31T00:00:00Z')}
    `;
    const rows = await this.prisma.$queryRaw<Array<{ visit_count: bigint; billed: Prisma.Decimal | null }>>`
      SELECT COUNT(*)::bigint AS "visit_count", COALESCE(SUM(t."total"), 0) AS "billed"
      FROM (
        SELECT v."id", COALESCE(v."manualTotal", i."itemSum") AS "total"
        FROM "Visit" v
        LEFT JOIN (
          SELECT "visitId", SUM("price") AS "itemSum"
          FROM "AnalysisLineItem"
          GROUP BY "visitId"
        ) i ON i."visitId" = v."id"
        ${bounds}
      ) t
    `;
    const row = rows[0];
    return {
      visitCount: Number(row?.visit_count ?? 0),
      billed:
        row?.billed === null || row?.billed === undefined
          ? new Prisma.Decimal(0)
          : new Prisma.Decimal(row.billed),
    };
  }

  /**
   * Wave DR-52: Σ settlement amounts of the visits whose `visitAt` is in the
   * window (the visit-axis outstanding subtraction companion).
   */
  async adjustmentSumInWindow(
    visitAtFrom?: Date | null,
    visitAtToExclusive?: Date | null,
  ): Promise<Prisma.Decimal> {
    const rows = await this.prisma.$queryRaw<Array<{ settled: Prisma.Decimal | null }>>`
      SELECT COALESCE(SUM(a."amount"), 0) AS "settled"
      FROM "VisitAdjustment" a
      JOIN "Visit" v ON v."id" = a."visitId"
      WHERE v."visitAt" >= ${visitAtFrom ?? new Date(0)}
        AND v."visitAt" < ${visitAtToExclusive ?? new Date('9999-12-31T00:00:00Z')}
    `;
    const settled = rows[0]?.settled;
    return settled === null || settled === undefined ? new Prisma.Decimal(0) : new Prisma.Decimal(settled);
  }
}
