import { Module } from '@nestjs/common';
import { PaymentsModule } from '../payments/payments.module';
import { VisitsModule } from '../visits/visits.module';
import { ReportsController } from './reports.controller';
import { ReportsRepository } from './reports.repository';
import { ReportsService } from './reports.service';

/**
 * Reports module (Phase 03 groundwork for FR-REPORT-001..007): read-only
 * aggregates over the visit and payment axes. Composes the Phase 02 repos
 * (typed aggregates) with the one parameterized raw-SQL listing that needs
 * derived-column pagination.
 */
@Module({
  imports: [VisitsModule, PaymentsModule],
  controllers: [ReportsController],
  providers: [ReportsRepository, ReportsService],
  // Phase 05 dashboard composition (DR-37): the dashboard "outstanding" KPI
  // must be THE SAME definition/engine as the reports listing, so the
  // repository is exported for read-only reuse.
  exports: [ReportsRepository],
})
export class ReportsModule {}
