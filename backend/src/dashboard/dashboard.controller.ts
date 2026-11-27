import { Controller, Get, Query } from '@nestjs/common';
import { DashboardService } from './dashboard.service';
// Runtime VALUE import (never `import type`) — DECISIONS DR-30: the
// ValidationPipe binds `@Query` to the DTO class via reflect-metadata.
import { DashboardQueryDto } from './dashboard.dto';

/**
 * `GET /api/v1/dashboard` — the Phase 05 Home-Dashboard read-only aggregate
 * endpoint (ARCHITECTURE §4 addition, DR-36..DR-38). The controller performs
 * HTTP mapping only; window validation lives in `DashboardService` and every
 * figure is a persisted-data aggregate (client totals are never trusted).
 */
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get()
  overview(@Query() query: DashboardQueryDto): ReturnType<DashboardService['overview']> {
    return this.dashboardService.overview(query);
  }
}
