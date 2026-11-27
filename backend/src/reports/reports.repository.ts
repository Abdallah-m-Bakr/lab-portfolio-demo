import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { idToString, toDecimal, toMoneyString } from '../common/decimal';
import { buildPageMeta, normalizePagination } from '../common/pagination';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Reports repository (read-only; ARCHITECTURE §4 "reports: read-only queries
 * + aggregates").
 *
 * Wave update (DR-52/DR-53, replaces the item-only aggregate): every figure
 * derives from the SAME authoritative definition —
 *   visit billed   = COALESCE(manualTotal, Σ priced items)
 *   visit settled  = Σ VisitAdjustment (never a payment)
 *   visit balance  = billed − Σ payments − Σ settlements
 * so a manual total or a settlement is visible identically everywhere.
 * Note pragmatics: SQL `SUM("price")` over a visit's items excludes NULL
 * prices — exactly the DR-53 "never 0" rule for the derived figure.
 *
 * Wiring note (A-17/A-18): `/reports/outstanding` filters and paginates on a
 * DERIVED column across joined aggregates — Prisma `where` cannot express
 * paginated derived aggregates, so this listing is one parameterized
 * `$queryRaw` statement per read. The template is composed ONLY from fixed
 * SQL text bound through `${Prisma.Sql}` fragments and `${value}` placeholders
 * — no user-derived text is ever concatenated (NFR-SEC-002;
 * injection-survival tests hit this path).
 */

export interface OutstandingVisitRow {
  visitId: string;
  visitAt: Date;
  customerId: string;
  customerName: string;
  customerPhone: string;
  visitTotal: string;
  paid: string;
  /** Σ settlements of this visit (wave DR-52). */
  settled: string;
  outstanding: string;
}

export interface OutstandingListing {
  rows: OutstandingVisitRow[];
  meta: ReturnType<typeof buildPageMeta>;
  totals: { matchingVisits: number; outstandingAggregate: string };
}

export interface OutstandingListParams {
  visitAtFrom?: Date | null;
  visitAtToExclusive?: Date | null;
  includeFullyPaid?: boolean;
  page?: number | string;
  pageSize?: number | string;
}

/** Wave: per-analysis-aggregate report row (top-analyses + report table). */
export interface AnalysisAggregateRow {
  name: string;
  /** Matched (line-item) rows of this analysis name. */
  count: number;
  pricedCount: number;
  /** Exact Σ price of the PRICED rows (unpriced excluded, never 0 — DR-53). */
  revenue: string;
}

export interface AnalysisAggregateTotals {
  distinctAnalyses: number;
  itemsCount: number;
  unpricedItems: number;
  revenueTotal: string;
}

export interface AnalysisAggregateParams {
  visitAtFrom?: Date | null;
  visitAtToExclusive?: Date | null;
}

interface OutstandingRawRow {
  visitId: bigint;
  visitAt: Date;
  customerId: bigint;
  customerName: string;
  customerPhone: string;
  visitTotal: string;
  paid: string;
  settled: string;
  outstanding: string;
}

interface CountRow {
  count: number;
}

interface AggregateRow {
  aggregate: string | null;
}

interface AnalysisRawRow {
  name: string;
  count: number;
  pricedCount: number;
  revenue: string | null;
}

interface AnalysisTotalsRawRow {
  distinct: number;
  items: number;
  unpriced: number;
  revenue: string | null;
}

/**
 * Builds the static WHERE fragment. Every parameter flows through a bound
 * `${value}` placeholder; only the PRESENCE of a condition varies, never its
 * text (the fragment pieces are compile-time literals).
 */
function buildOutstandingWhere(
  from: Date | null | undefined,
  toExclusive: Date | null | undefined,
  includeFullyPaid: boolean,
): Prisma.Sql {
  const conditions: Prisma.Sql[] = [];
  if (from != null) {
    conditions.push(Prisma.sql`v."visitAt" >= ${from}`);
  }
  if (toExclusive != null) {
    conditions.push(Prisma.sql`v."visitAt" < ${toExclusive}`);
  }
  if (!includeFullyPaid) {
    conditions.push(Prisma.sql`t."balance" > 0`);
  }
  if (conditions.length === 0) {
    return Prisma.empty;
  }
  return Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}`;
}

function buildWindowWhere(from: Date | null | undefined, toExclusive: Date | null | undefined): Prisma.Sql {
  const conditions: Prisma.Sql[] = [];
  if (from != null) {
    conditions.push(Prisma.sql`v."visitAt" >= ${from}`);
  }
  if (toExclusive != null) {
    conditions.push(Prisma.sql`v."visitAt" < ${toExclusive}`);
  }
  if (conditions.length === 0) {
    return Prisma.empty;
  }
  return Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}`;
}

/**
 * The shared aggregates CTE (wave DR-52/53): one source of truth for billed,
 * paid, settled and balance per visit so every listing/aggregate agrees.
 */
function baseCte(): Prisma.Sql {
  return Prisma.sql`
  WITH itemTotals AS (
    SELECT "visitId", SUM("price") AS "total" FROM "AnalysisLineItem" GROUP BY "visitId"
  ), paymentTotals AS (
    SELECT "visitId", SUM("amount") AS "paid" FROM "Payment" GROUP BY "visitId"
  ), adjustmentTotals AS (
    SELECT "visitId", SUM("amount") AS "settled" FROM "VisitAdjustment" GROUP BY "visitId"
  ), visitTotals AS (
    SELECT v."id" AS "visitId",
           COALESCE(v."manualTotal", i."total") AS "billed",
           COALESCE(p."paid", 0) AS "paid",
           COALESCE(a."settled", 0) AS "settled",
           COALESCE(v."manualTotal", i."total") - COALESCE(p."paid", 0) - COALESCE(a."settled", 0) AS "balance"
    FROM "Visit" v
    LEFT JOIN itemTotals i ON i."visitId" = v."id"
    LEFT JOIN paymentTotals p ON p."visitId" = v."id"
    LEFT JOIN adjustmentTotals a ON a."visitId" = v."id"
  )`;
}

@Injectable()
export class ReportsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The whole-set open-balance TOTAL (Phase 05 dashboard KPI 5, DR-37; wave
   * DR-52 redefines the balance): Σ (billed − paid − settled) over visits
   * where the balance > 0 — the exact same definition/engine/filter as the
   * `/reports/outstanding` listing's `totals.outstandingAggregate` (default
   * filter, no visitAt window). One parameterized raw-SQL aggregate with the
   * same sanitized-fragment discipline as `listOutstanding`.
   */
  async sumOpenOutstanding(): Promise<Prisma.Decimal> {
    const aggregateStmt: Prisma.Sql = Prisma.sql`${baseCte()}
      SELECT COALESCE(SUM(t."balance"), 0)::text AS "aggregate"
      FROM (
        SELECT t."visitId", t."balance"
        FROM visitTotals t
        WHERE t."balance" > 0
      ) t`;
    const aggregateRows = await this.prisma.$queryRaw<AggregateRow[]>(aggregateStmt);
    const aggregate = aggregateRows[0]?.aggregate ?? '0';
    return toDecimal(aggregate);
  }

  /**
   * Outstanding-balance listing (FR-REPORT-005; wave DR-52 balance): visits
   * whose billed − paid − settled is > 0 — zero-balance visits are excluded
   * by default and returned only with `includeFullyPaid`, optionally
   * restricted to a visitAt window, newest visits first. Three batched
   * queries (page rows + count + Σ outstanding over the same filtered set).
   */
  async listOutstanding(params: OutstandingListParams): Promise<OutstandingListing> {
    const { page, pageSize, skip, take } = normalizePagination(params);
    const where = buildOutstandingWhere(
      params.visitAtFrom,
      params.visitAtToExclusive,
      params.includeFullyPaid === true,
    );
    const cte = baseCte();

    const rowsStmt: Prisma.Sql = Prisma.sql`${cte}
      SELECT v."id" AS "visitId", v."visitAt" AS "visitAt", v."customerId" AS "customerId",
             c."name" AS "customerName", c."phone" AS "customerPhone",
             t."billed" AS "visitTotal", t."paid" AS "paid", t."settled" AS "settled",
             t."balance" AS "outstanding"
      FROM "Visit" v
      JOIN "Customer" c ON c."id" = v."customerId"
      JOIN visitTotals t ON t."visitId" = v."id"
      ${where}
      ORDER BY v."visitAt" DESC, v."id" DESC
      LIMIT ${take} OFFSET ${skip}`;

    const countStmt: Prisma.Sql = Prisma.sql`${cte}
      SELECT COUNT(*)::int AS "count"
      FROM "Visit" v
      JOIN visitTotals t ON t."visitId" = v."id"
      ${where}`;

    const aggregateStmt: Prisma.Sql = Prisma.sql`${cte}
      SELECT COALESCE(SUM(t."balance"), 0)::text AS "aggregate"
      FROM visitTotals t
      JOIN "Visit" v ON v."id" = t."visitId"
      ${where}`;

    const [rows, countRows, aggregateRows] = await this.prisma.$transaction([
      this.prisma.$queryRaw<OutstandingRawRow[]>(rowsStmt),
      this.prisma.$queryRaw<CountRow[]>(countStmt),
      this.prisma.$queryRaw<AggregateRow[]>(aggregateStmt),
    ]);

    const count = countRows[0]?.count ?? 0;
    const aggregate = aggregateRows[0]?.aggregate ?? '0';

    return {
      rows: rows.map((row) => ({
        visitId: idToString(row.visitId),
        visitAt: row.visitAt,
        customerId: idToString(row.customerId),
        customerName: row.customerName,
        customerPhone: row.customerPhone,
        visitTotal: toMoneyString(row.visitTotal),
        paid: toMoneyString(row.paid),
        settled: toMoneyString(row.settled),
        outstanding: toMoneyString(row.outstanding),
      })),
      meta: buildPageMeta(count, { page, pageSize }),
      totals: { matchingVisits: count, outstandingAggregate: toMoneyString(aggregate) },
    };
  }

  /**
   * Wave FR-UX-004/DR-52: one customer's whole-file financial summary, built
   * from the SAME authoritative CTE as every report (billed = manualTotal ??
   * Σ priced items; balance = billed − paid − settled) — the customer detail
   * can never disagree with the reports.
   */
  async customerFinancialSummary(customerId: bigint): Promise<{
    visitCount: number;
    totalBilled: Prisma.Decimal;
    totalPaid: Prisma.Decimal;
    totalSettled: Prisma.Decimal;
    totalOutstanding: Prisma.Decimal;
  } | null> {
    const cte = baseCte();
    const rowsStmt: Prisma.Sql = Prisma.sql`${cte}
      SELECT COALESCE(COUNT(*), 0)::int AS "visits",
             COALESCE(SUM(t."billed"), 0)::text AS "billed",
             COALESCE(SUM(t."paid"), 0)::text AS "paid",
             COALESCE(SUM(t."settled"), 0)::text AS "settled",
             COALESCE(SUM(t."balance"), 0)::text AS "outstanding"
      FROM "Visit" v
      JOIN visitTotals t ON t."visitId" = v."id"
      WHERE v."customerId" = ${customerId}`;
    const rows =
      await this.prisma.$queryRaw<
        Array<{ visits: number; billed: string; paid: string; settled: string; outstanding: string }>
      >(rowsStmt);
    const row = rows[0];
    if (row === undefined) {
      return null;
    }
    const visitsCount = Number(row.visits);
    if (visitsCount === 0) {
      // No visits: caller decides the null-vs-zero semantics (the customer may
      // exist, so zero totals are legitimate but the shape stays documented).
    }
    return {
      visitCount: visitsCount,
      totalBilled: toDecimal(row.billed),
      totalPaid: toDecimal(row.paid),
      totalSettled: toDecimal(row.settled),
      totalOutstanding: toDecimal(row.outstanding),
    };
  }

  /**
   * Wave: analysis-name aggregates (FR-UX-007 operational reports) — rows
   * grouped by the case-insensitive analysis name over the visitAt window,
   * revenue counting priced rows only (never 0-substituting, DR-53). Three
   * batched queries (page rows + totals + window item counts), constant size.
   */
  async listAnalysisAggregates(
    params: AnalysisAggregateParams & { limit?: number; bundledTotals?: boolean },
  ): Promise<{ rows: AnalysisAggregateRow[]; totals: AnalysisAggregateTotals }> {
    const windowWhere = buildWindowWhere(params.visitAtFrom, params.visitAtToExclusive);
    const limit = params.limit ?? 50;

    const rowsStmt: Prisma.Sql = Prisma.sql`${baseCte()}
      SELECT MIN(i."name") AS "name",
             COUNT(*)::int AS "count",
             COUNT(i."price")::int AS "pricedCount",
             COALESCE(SUM(i."price"), 0)::text AS "revenue"
      FROM "AnalysisLineItem" i
      JOIN "Visit" v ON v."id" = i."visitId"
      ${windowWhere}
      GROUP BY LOWER(i."name")
      ORDER BY "count" DESC, 1 ASC
      LIMIT ${limit}`;

    const totalsStmt: Prisma.Sql = Prisma.sql`${baseCte()}
      SELECT (COUNT(DISTINCT LOWER(i."name")))::int AS "distinct",
             COUNT(i."id")::int AS "items",
             (COUNT(i."id") - COUNT(i."price"))::int AS "unpriced",
             COALESCE(SUM(i."price"), 0)::text AS "revenue"
      FROM "AnalysisLineItem" i
      JOIN "Visit" v ON v."id" = i."visitId"
      ${windowWhere}`;

    const [rows, totalsRows] = await this.prisma.$transaction([
      this.prisma.$queryRaw<AnalysisRawRow[]>(rowsStmt),
      this.prisma.$queryRaw<AnalysisTotalsRawRow[]>(totalsStmt),
    ]);

    const totalsRow = totalsRows[0];
    return {
      rows: rows.map((row) => ({
        name: row.name,
        count: Number(row.count),
        pricedCount: Number(row.pricedCount),
        revenue: toMoneyString(row.revenue ?? '0'),
      })),
      totals: {
        distinctAnalyses: Number(totalsRow?.distinct ?? 0),
        itemsCount: Number(totalsRow?.items ?? 0),
        unpricedItems: Number(totalsRow?.unpriced ?? 0),
        revenueTotal: toMoneyString(totalsRow?.revenue ?? '0'),
      },
    };
  }

  /**
   * Wave FR-UX-007: customers CREATED (createdAt axis) inside the window —
   * an operational headcount, always presented under its own axis label.
   */
  async customersCountInWindow(from?: Date, toExclusive?: Date): Promise<number> {
    return this.prisma.customer.count({
      where: {
        createdAt: {
          ...(from ? { gte: from } : {}),
          ...(toExclusive ? { lt: toExclusive } : {}),
        },
      },
    });
  }
}
