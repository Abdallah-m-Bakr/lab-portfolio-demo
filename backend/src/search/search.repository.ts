import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { idToString, toMoneyString } from '../common/decimal';
import { PrismaService } from '../prisma/prisma.service';
import { VisitListItemRecord, VisitsRepository } from '../visits/visits.repository';

/**
 * Global-search repository (wave FR-UX-006 + the search-completion wave):
 * parallel bounded probes across REAL fields only —
 * - customers: name OR phone contains (case-insensitive);
 * - visits: numeric query → id equality; text → customer name/phone contains
 *   OR doctorName contains OR any line-item name contains;
 * - analyses (line items): name contains; numeric → price equality;
 * - payments: numeric → amount equality; method label contains.
 *
 * Date-scoped probing (period + search consistency wave): an optional
 * resolved window narrows every DATE-CARRYING domain — visits by `visitAt`,
 * analyses by their PARENT visit's `visitAt` (the same visit-axis rule the
 * /analyses search applies), payments by `paidAt`. Customers carry no date
 * dimension and are therefore NEVER matched by a dated probe (the caller
 * passes no range for them). Bounds are absolute instants: `>= from` and
 * `< toExclusive` (the caller widens the inclusive `to` microsecond-exactly —
 * the shared `resolveRangePair` contract).
 *
 * Every probe is LIMIT/OFFSET-bounded (page/pageSize through the §1.4 clamp;
 * the legacy whole-envelope call passes page 1 + the service's category cap)
 * and every pattern flows through parameterized templates (NFR-SEC-002). The
 * trigram indexes added by the wave migration back the `ILIKE '%q%'` probes.
 * Category counts are exact (same filters, COUNT) so the UI's pagination and
 * match counts stay honest.
 *
 * Row shapes REUSE the owning domain's DTO-free records so ONE client table
 * renders both the page and the search section from the same columns code:
 * customers = customers.repository `CustomerRecord`, visits = visits
 * repository `VisitListItemRecord` (the full financial envelope incl. the
 * manual/partial total chips), payments = the `/payments` range record.
 */

/** Resolved absolute-instant window: `>= from`, `< toExclusive` (both optional). */
export interface SearchDateWindow {
  from?: Date | null;
  toExclusive?: Date | null;
}

/** The window's SQL fragment on `column` — empty when no bound is present. */
function windowSql(column: string, window: SearchDateWindow | undefined): Prisma.Sql {
  if (window === undefined || (window.from == null && window.toExclusive == null)) {
    return Prisma.empty;
  }
  const bounds: Prisma.Sql[] = [];
  if (window.from != null) {
    bounds.push(Prisma.sql`${Prisma.raw(column)} >= ${window.from}`);
  }
  if (window.toExclusive != null) {
    bounds.push(Prisma.sql`${Prisma.raw(column)} < ${window.toExclusive}`);
  }
  return Prisma.sql` AND ${Prisma.join(bounds, ' AND ')}`;
}

export interface SearchCustomerHit {
  id: string;
  name: string;
  phone: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface SearchLineItemHit {
  id: string;
  name: string;
  price: string | null;
  visitId: string;
  visitAt: Date;
  customerName: string;
}

export interface SearchPaymentHit {
  id: string;
  amount: string;
  paidAt: Date;
  methodCode: string;
  methodName: string;
  visitId: string;
  customerName: string;
  customerPhone: string;
}

export interface GlobalSearchResult {
  categories: Array<{
    key: 'customers' | 'visits' | 'analyses' | 'payments';
    limit: number;
    total: number;
    rows: Array<SearchCustomerHit | VisitListItemRecord | SearchLineItemHit | SearchPaymentHit>;
  }>;
}

interface RawVisitIdRow {
  visitId: bigint;
}

@Injectable()
export class SearchRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly visitsRepository: VisitsRepository,
  ) {}

  async findCustomers(
    query: string,
    limit: number,
    skip = 0,
  ): Promise<{ rows: SearchCustomerHit[]; total: number }> {
    const where: Prisma.CustomerWhereInput = {
      OR: [{ name: { contains: query, mode: 'insensitive' } }, { phone: { contains: query } }],
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.customer.findMany({
        where,
        select: { id: true, name: true, phone: true, createdAt: true, updatedAt: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip,
        take: limit,
      }),
      this.prisma.customer.count({ where }),
    ]);
    return {
      rows: rows.map((row) => ({
        id: idToString(row.id),
        name: row.name,
        phone: row.phone,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      })),
      total,
    };
  }

  /**
   * Includes a visit-id exact hit when the query is a plain number. The
   * predicate resolves the MATCHING IDS server-side (bounded page + exact
   * total), then the FULL page rows reuse `VisitsRepository.listByIds` —
   * the same mapping the visits page itself renders on screen. An optional
   * window narrows the rows to `visitAt` in it (dated probe).
   */
  async findVisits(
    query: string,
    limit: number,
    skip = 0,
    window?: SearchDateWindow,
  ): Promise<{ rows: VisitListItemRecord[]; total: number }> {
    const isNumeric = /^\d+$/.test(query);
    const pattern = `%${query}%`;

    // Text filters on joined REAL fields (customer, doctor, item names).
    const textFilter = Prisma.sql`
      EXISTS (SELECT 1 FROM "Customer" c2 WHERE c2."id" = v."customerId"
              AND (c2."name" ILIKE ${pattern} OR c2."phone" ILIKE ${pattern}))
      OR (v."doctorName" IS NOT NULL AND v."doctorName" ILIKE ${pattern})
      OR EXISTS (SELECT 1 FROM "AnalysisLineItem" li2 WHERE li2."visitId" = v."id"
              AND li2."name" ILIKE ${pattern})`;

    // The visit-id equality predicate exists ONLY for numeric queries —
    // building it with a non-numeric query would crash (BigInt throws),
    // so this fragment never exists otherwise.
    const dateFilter = windowSql('v."visitAt"', window);
    const predicate: Prisma.Sql = isNumeric
      ? Prisma.sql`((v."id" = ${BigInt(query)}) OR (${textFilter}))${dateFilter}`
      : Prisma.sql`(${textFilter})${dateFilter}`;

    const rowsStmt: Prisma.Sql = Prisma.sql`
      SELECT v."id" AS "visitId"
      FROM "Visit" v
      WHERE ${predicate}
      ORDER BY v."visitAt" DESC, v."id" DESC
      LIMIT ${limit} OFFSET ${skip}`;

    const totalStmt: Prisma.Sql = Prisma.sql`
      SELECT COUNT(*)::bigint AS "count"
      FROM "Visit" v
      WHERE ${predicate}`;

    const [idRows, totalRows] = await this.prisma.$transaction([
      this.prisma.$queryRaw<RawVisitIdRow[]>(rowsStmt),
      this.prisma.$queryRaw<Array<{ count: bigint }>>(totalStmt),
    ]);

    const hitIds = idRows.map((row) => row.visitId);
    const rows = hitIds.length > 0 ? await this.visitsRepository.listByIds(hitIds) : [];
    return { rows, total: Number(totalRows[0]?.count ?? 0) };
  }

  async findLineItems(
    query: string,
    limit: number,
    skip = 0,
    window?: SearchDateWindow,
  ): Promise<{ rows: SearchLineItemHit[]; total: number }> {
    const isNumeric = /^\d+(\.\d{1,2})?$/.test(query);
    const where: Prisma.AnalysisLineItemWhereInput = {
      ...(isNumeric
        ? {
            OR: [
              { name: { contains: query, mode: 'insensitive' } },
              { price: { equals: toMoneyString(query) } },
            ],
          }
        : { name: { contains: query, mode: 'insensitive' } }),
      // Dated probe: the item's PARENT visit instant (the same visit-axis
      // rule the /analyses search and the visits table apply — DR-53's
      // visit-window semantics, never a per-item date).
      visit: {
        visitAt: {
          ...(window?.from ? { gte: window.from } : {}),
          ...(window?.toExclusive ? { lt: window.toExclusive } : {}),
        },
      },
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.analysisLineItem.findMany({
        where,
        select: {
          id: true,
          name: true,
          price: true,
          visit: { select: { id: true, visitAt: true, customer: { select: { name: true } } } },
        },
        orderBy: [{ visit: { visitAt: 'desc' } }, { id: 'desc' }],
        skip,
        take: limit,
      }),
      this.prisma.analysisLineItem.count({ where }),
    ]);
    return {
      rows: rows.map((row) => ({
        id: idToString(row.id),
        name: row.name,
        price: row.price === null ? null : toMoneyString(row.price),
        visitId: idToString(row.visit.id),
        visitAt: row.visit.visitAt,
        customerName: row.visit.customer.name,
      })),
      total,
    };
  }

  async findPayments(
    query: string,
    limit: number,
    skip = 0,
    window?: SearchDateWindow,
  ): Promise<{ rows: SearchPaymentHit[]; total: number }> {
    const isNumeric = /^\d+(\.\d{1,2})?$/.test(query);
    const where: Prisma.PaymentWhereInput = {
      ...(isNumeric
        ? {
            OR: [
              { amount: { equals: toMoneyString(query) } },
              { method: { name: { contains: query, mode: 'insensitive' } } },
              { method: { code: { contains: query, mode: 'insensitive' } } },
            ],
          }
        : {
            OR: [
              { method: { name: { contains: query, mode: 'insensitive' } } },
              { method: { code: { contains: query, mode: 'insensitive' } } },
            ],
          }),
      // Dated probe: the payment's OWN instant (paidAt), not the visit's —
      // the section shows payment rows, so the payment date is the honest one.
      paidAt: {
        ...(window?.from ? { gte: window.from } : {}),
        ...(window?.toExclusive ? { lt: window.toExclusive } : {}),
      },
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.payment.findMany({
        where,
        select: {
          id: true,
          amount: true,
          paidAt: true,
          method: { select: { code: true, name: true } },
          visit: { select: { id: true, customer: { select: { name: true, phone: true } } } },
        },
        orderBy: [{ paidAt: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
      }),
      this.prisma.payment.count({ where }),
    ]);
    return {
      rows: rows.map((row) => ({
        id: idToString(row.id),
        amount: toMoneyString(row.amount),
        paidAt: row.paidAt,
        methodCode: row.method.code,
        methodName: row.method.name,
        visitId: idToString(row.visit.id),
        customerName: row.visit.customer.name,
        customerPhone: row.visit.customer.phone,
      })),
      total,
    };
  }
}
