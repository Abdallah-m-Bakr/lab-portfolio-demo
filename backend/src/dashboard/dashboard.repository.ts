import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ReportsRepository } from '../reports/reports.repository';

/**
 * Dashboard repository (Phase 05 — DR-37/DR-38): the read-only projections
 * behind `GET /api/v1/dashboard`.
 *
 * Query-shape rules (NFR-PERF-002 / A-29):
 * - every figure is an **independent scalar aggregate** (count or `_sum`) —
 *   never a joined row set, so records or payments can never be counted or
 *   summed twice through a JOIN;
 * - the overview queries run batched inside ONE transaction; the outstanding
 *   aggregate reuses the reports engine (same definition as
 *   `GET /reports/outstanding`, DR-37) as a separate batched read;
 * - the query count is constant regardless of the data volume (5 batched
 *   aggregates + 1 outstanding aggregate per request; each chart day = one
 *   count window).
 */

/** DTO-free KPI bundle before service-side money serialization. */
export interface DashboardAggregate {
  customersTotal: number;
  visitsToday: number;
  analysesCount: number;
  collectedToday: Prisma.Decimal | null;
  collectedInRange: Prisma.Decimal | null;
  outstandingTotal: Prisma.Decimal;
}

/** Exact instants resolved by the service (upper bounds already exclusive). */
export interface DashboardAggregateParams {
  visitFrom: Date;
  visitToExclusive: Date;
  analysesFrom: Date;
  analysesToExclusive: Date;
  collectedTodayFrom: Date;
  collectedTodayToExclusive: Date;
  collectedFrom: Date;
  collectedToExclusive: Date;
  /** Seven [start, nextStart) chart windows (ms exact, client calendar). */
  dayWindows: Array<{ start: Date; endExclusive: Date }>;
}

@Injectable()
export class DashboardRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reportsRepository: ReportsRepository,
  ) {}

  /**
   * All six KPI projections. `Σ` queries are dedicated `_sum(price|amount)`
   * aggregates over exactly one axis (visitAt or paidAt) — DR-37's rule that
   * the two axes are never conflated is enforced by construction.
   */
  async aggregateOverview(params: DashboardAggregateParams): Promise<DashboardAggregate> {
    const [customersTotal, visitsToday, analysesCount, collectedToday, collectedInRange] =
      await this.prisma.$transaction([
        this.prisma.customer.count({}),
        this.prisma.visit.count({
          where: { visitAt: { gte: params.visitFrom, lt: params.visitToExclusive } },
        }),
        this.prisma.analysisLineItem.count({
          where: {
            visit: { visitAt: { gte: params.analysesFrom, lt: params.analysesToExclusive } },
          },
        }),
        this.prisma.payment.aggregate({
          where: {
            paidAt: { gte: params.collectedTodayFrom, lt: params.collectedTodayToExclusive },
          },
          _sum: { amount: true },
        }),
        this.prisma.payment.aggregate({
          where: { paidAt: { gte: params.collectedFrom, lt: params.collectedToExclusive } },
          _sum: { amount: true },
        }),
      ]);

    const outstandingTotal = await this.reportsRepository.sumOpenOutstanding();

    return {
      customersTotal,
      visitsToday,
      analysesCount,
      collectedToday: collectedToday._sum.amount,
      collectedInRange: collectedInRange._sum.amount,
      outstandingTotal,
    };
  }

  /**
   * Real per-day visit counts, aligned 1:1 with the submitted day windows.
   * Each day is its own `[start, endExclusive)` window — exact instants for
   * every calendar day, so DST-transition days need no offset approximation
   * (DR-38). Counts are plain visit rows — zero-filled by the caller, never
   * invented by the data layer.
   */
  async countsPerDay(dayWindows: Array<{ start: Date; endExclusive: Date }>): Promise<number[]> {
    const counts = await this.prisma.$transaction(
      dayWindows.map((window) =>
        this.prisma.visit.count({
          where: { visitAt: { gte: window.start, lt: window.endExclusive } },
        }),
      ),
    );
    return [...counts];
  }
}
