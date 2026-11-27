import { Module } from '@nestjs/common';
import { ReportsModule } from '../reports/reports.module';
import { DashboardController } from './dashboard.controller';
import { DashboardRepository } from './dashboard.repository';
import { DashboardService } from './dashboard.service';

/**
 * Dashboard module (Phase 05 — DR-36/DR-37): one read-only aggregate
 * composition. Composes the reports engine (outstanding definition parity,
 * DR-37) over the global Prisma service for the scalar count/sum aggregates.
 * No writes exist on this surface by design.
 */
@Module({
  imports: [ReportsModule],
  controllers: [DashboardController],
  providers: [DashboardRepository, DashboardService],
})
export class DashboardModule {}
