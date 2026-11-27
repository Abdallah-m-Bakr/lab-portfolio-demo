import { Controller, Get, Query } from '@nestjs/common';
import { AnalysesReportQueryDto, OutstandingQueryDto, ReportsSummaryQueryDto } from './reports.dto';
import { ReportsService } from './reports.service';
import { ReportsRepository } from './reports.repository';

/**
 * Reports endpoints (ARCHITECTURE §4 inventory + wave FR-UX-007;
 * server-derived only):
 * - `GET /api/v1/reports/summary?visitFrom&visitTo&payFrom&payTo`
 * - `GET /api/v1/reports/overview?visitFrom&visitTo&payFrom&payTo` (wave)
 * - `GET /api/v1/reports/analyses?from&to` (wave: per-analysis aggregates)
 * - `GET /api/v1/reports/outstanding?from&to&includeFullyPaid&page&pageSize`
 *
 * Responses use the `{ data }` envelope; the two report axes are distinctly
 * labeled (`visitAxis` / `paymentAxis`) so presentation code can never show
 * one under the other's heading (FR-REPORT-006). The open-balance response
 * also carries `totals` with the aggregate computed over the same filtered
 * set (the data slice is the current page).
 */
@Controller('reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('summary')
  async summary(
    @Query() query: ReportsSummaryQueryDto,
  ): Promise<{ data: Awaited<ReturnType<ReportsService['summary']>> }> {
    return { data: await this.reportsService.summary(query) };
  }

  /** Wave FR-UX-007: operational overview (axes labeled inside the payload). */
  @Get('overview')
  async overview(
    @Query() query: ReportsSummaryQueryDto,
  ): Promise<{ data: Awaited<ReturnType<ReportsService['overview']>> }> {
    return { data: await this.reportsService.overview(query) };
  }

  /** Wave FR-UX-007: per-analysis aggregates over a visitAt window. */
  @Get('analyses')
  analysesReport(@Query() query: AnalysesReportQueryDto): Promise<{
    data: Awaited<ReturnType<ReportsService['analysesReport']>>;
  }> {
    return this.reportsService.analysesReport(query).then((report) => ({ data: report }));
  }

  @Get('outstanding')
  outstanding(@Query() query: OutstandingQueryDto): Promise<{
    data: Awaited<ReturnType<ReportsRepository['listOutstanding']>>['rows'];
    meta: Awaited<ReturnType<ReportsRepository['listOutstanding']>>['meta'];
    totals: { matchingVisits: number; outstandingAggregate: string };
  }> {
    return this.reportsService.outstandingList(query);
  }
}
