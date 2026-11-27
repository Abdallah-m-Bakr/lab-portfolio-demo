import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { toMoneyString } from '../common/decimal';
import { resolveRangePair, type ResolvedRange } from '../common/query/query-helpers';
import { PaymentsRepository } from '../payments/payments.repository';
import { ReportsRepository } from './reports.repository';
import type { AnalysesReportQueryDto, OutstandingQueryDto, ReportsSummaryQueryDto } from './reports.dto';
import { VisitsRepository } from '../visits/visits.repository';

/**
 * Reports service (FR-REPORT-001..007 groundwork; server-derived only —
 * client-supplied totals are never trusted, FR-REPORT-007).
 *
 * Axis labels are part of the response contract (DR-19/FR-REPORT-006):
 * `visitAxis` aggregates over visits in the visitAt window; `paymentAxis`
 * aggregates collections in the independent paidAt window. The two axes are
 * never conflated; identical request shapes map to identical response shapes
 * so presentation can never show one under the other's heading.
 *
 * Wave DR-52: the visit-axis balance now subtracts settlements too —
 * outstanding = billed − paid − settled with billed = manualTotal ?? Σ priced
 * items (DR-53). Wave FR-UX-007 adds the operational overview + per-analysis
 * aggregates, all figures server-derived.
 */
@Injectable()
export class ReportsService {
  constructor(
    private readonly visitsRepository: VisitsRepository,
    private readonly paymentsRepository: PaymentsRepository,
    private readonly reportsRepository: ReportsRepository,
  ) {}

  /**
   * Period aggregates: visits axis (count / billed / paid / settled /
   * outstanding of the period's visits) + payments axis (collections in the
   * paidAt window). FP arithmetic is excluded by construction —
   * `Prisma.Decimal` end to end.
   */
  async summary(dto: ReportsSummaryQueryDto): Promise<{
    visitAxis: {
      visitCount: number;
      totalBilled: string;
      totalPaid: string;
      totalSettled: string;
      totalOutstanding: string;
    };
    paymentAxis: { totalCollected: string };
  }> {
    const visitRange: ResolvedRange = resolveRangePair(dto.visitFrom, dto.visitTo);
    const payRange: ResolvedRange = resolveRangePair(dto.payFrom, dto.payTo);

    const visitAgg = await this.visitsRepository.aggregateInWindow(visitRange.from, visitRange.toExclusive);
    // Σ payments of the period's visits (visit axis — DECISIONS DR-05 wording:
    // "for that period's visits", independent from the payment-date axis).
    const [paidAggregate, settledAggregate] = await Promise.all([
      this.paymentsRepository.sumForVisitsInRange(visitRange.from, visitRange.toExclusive),
      this.visitsRepository.adjustmentSumInWindow(visitRange.from, visitRange.toExclusive),
    ]);
    const paid = paidAggregate ?? new Prisma.Decimal(0);
    const settled = settledAggregate ?? new Prisma.Decimal(0);
    const collectedAggregate = await this.paymentsRepository.sumByPaidAtRange(
      payRange.from,
      payRange.toExclusive,
    );

    return {
      visitAxis: {
        visitCount: visitAgg.visitCount,
        totalBilled: toMoneyString(visitAgg.billed),
        totalPaid: toMoneyString(paid),
        totalSettled: toMoneyString(settled),
        totalOutstanding: toMoneyString(visitAgg.billed.minus(paid).minus(settled)),
      },
      paymentAxis: { totalCollected: toMoneyString(collectedAggregate ?? new Prisma.Decimal(0)) },
    };
  }

  /**
   * Wave FR-UX-007 operational overview — one period, every figure labeled
   * with ITS axis: the visit window (visitAt) drives visits/billed/paid/
   * settled/outstanding + per-analysis aggregates; the same calendar window
   * on the paidAt axis drives the collections figure; `newCustomers` counts
   * customer creation (createdAt) in the window. No figure is invented —
   * each is its own axis, clearly labeled in the response and the UI.
   */
  async overview(dto: ReportsSummaryQueryDto): Promise<{
    visitAxis: {
      visitCount: number;
      totalBilled: string;
      totalPaid: string;
      totalSettled: string;
      totalOutstanding: string;
    };
    paymentAxis: { totalCollected: string };
    operations: {
      newCustomers: number;
      analyses: {
        distinctAnalyses: number;
        itemsCount: number;
        unpricedItems: number;
        revenueTotal: string;
        topAnalyses: Awaited<ReturnType<ReportsRepository['listAnalysisAggregates']>>['rows'];
      };
    };
    wholeSet: { outstandingTotal: string };
  }> {
    const visitRange: ResolvedRange = resolveRangePair(dto.visitFrom, dto.visitTo);
    const payRange: ResolvedRange = resolveRangePair(dto.payFrom, dto.payTo);

    const [visitAgg, paidAgg, settledAgg, collectedAgg, analysisAgg, newCustomers, outstandingTotal] =
      await Promise.all([
        this.visitsRepository.aggregateInWindow(visitRange.from, visitRange.toExclusive),
        this.paymentsRepository.sumForVisitsInRange(visitRange.from, visitRange.toExclusive),
        this.visitsRepository.adjustmentSumInWindow(visitRange.from, visitRange.toExclusive),
        this.paymentsRepository.sumByPaidAtRange(payRange.from, payRange.toExclusive),
        this.reportsRepository.listAnalysisAggregates({
          visitAtFrom: visitRange.from,
          visitAtToExclusive: visitRange.toExclusive,
          limit: 8,
        }),
        this.reportsRepository.customersCountInWindow(
          visitRange.from ?? undefined,
          visitRange.toExclusive ?? undefined,
        ),
        this.reportsRepository.sumOpenOutstanding(),
      ]);

    const paid = paidAgg ?? new Prisma.Decimal(0);
    const settled = settledAgg ?? new Prisma.Decimal(0);

    return {
      visitAxis: {
        visitCount: visitAgg.visitCount,
        totalBilled: toMoneyString(visitAgg.billed),
        totalPaid: toMoneyString(paid),
        totalSettled: toMoneyString(settled),
        totalOutstanding: toMoneyString(visitAgg.billed.minus(paid).minus(settled)),
      },
      paymentAxis: { totalCollected: toMoneyString(collectedAgg ?? new Prisma.Decimal(0)) },
      operations: {
        newCustomers: newCustomers,
        analyses: {
          distinctAnalyses: analysisAgg.totals.distinctAnalyses,
          itemsCount: analysisAgg.totals.itemsCount,
          unpricedItems: analysisAgg.totals.unpricedItems,
          revenueTotal: analysisAgg.totals.revenueTotal,
          topAnalyses: analysisAgg.rows,
        },
      },
      wholeSet: { outstandingTotal: toMoneyString(outstandingTotal) },
    };
  }

  /**
   * Wave FR-UX-007 per-analysis aggregates (bounded rows — the cap is the
   * clear-result-limit rule, default 50 ≤ 100).
   */
  async analysesReport(dto: AnalysesReportQueryDto): Promise<{
    rows: Awaited<ReturnType<ReportsRepository['listAnalysisAggregates']>>['rows'];
    totals: Awaited<ReturnType<ReportsRepository['listAnalysisAggregates']>>['totals'];
  }> {
    const range = resolveRangePair(dto.from, dto.to);
    const agg = await this.reportsRepository.listAnalysisAggregates({
      visitAtFrom: range.from,
      visitAtToExclusive: range.toExclusive,
      limit: 50,
    });
    return { rows: agg.rows, totals: agg.totals };
  }

  /**
   * Outstanding balances (FR-REPORT-005 + wave DR-52): open-balance visits
   * (optionally in a visitAt window), plus a labeled aggregate over the SAME
   * filtered set — zero-balance visits are excluded unless
   * `includeFullyPaid=true`. Shape: `{ data, meta, totals }`.
   */
  async outstandingList(dto: OutstandingQueryDto): Promise<{
    totals: { matchingVisits: number; outstandingAggregate: string };
    data: Awaited<ReturnType<ReportsRepository['listOutstanding']>>['rows'];
    meta: Awaited<ReturnType<ReportsRepository['listOutstanding']>>['meta'];
  }> {
    const range = resolveRangePair(dto.from, dto.to);
    const includeFullyPaid = dto.includeFullyPaid === true || dto.includeFullyPaid === 'true';

    const listing = await this.reportsRepository.listOutstanding({
      visitAtFrom: range.from,
      visitAtToExclusive: range.toExclusive,
      includeFullyPaid,
      page: dto.page,
      pageSize: dto.pageSize,
    });
    return { data: listing.rows, meta: listing.meta, totals: listing.totals };
  }
}
