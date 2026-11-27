import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { parsePathId } from '../common/query/query-helpers';
import type { PagedResult } from '../common/pagination';
import { VisitsService } from './visits.service';
// NOTE: runtime value import (never `import type`) — the ValidationPipe binds
// `@Body`/`@Query` handlers to the DTO classes via reflect-metadata, so the
// class-validators must be registered when these controllers load.
import {
  AnalysesSearchQueryDto,
  CreateAdjustmentDto,
  CreateVisitDto,
  UpdateVisitDto,
  VisitListQueryDto,
} from './visits.dto';
import type {
  LineItemSearchRecord,
  LineItemSearchTotals,
  VisitAggregateRecord,
  VisitListItemRecord,
} from './visits.repository';

/**
 * Visit endpoints (ARCHITECTURE §4 inventory — FR-VISIT-001..009 + wave
 * FR-UX-005/007). The controller performs HTTP mapping only; financial/date
 * rules live in `VisitsService`, transaction safety in the Phase 02 toolkit
 * and its wave settlement twin (`visits/adjustments.transaction.ts`).
 */
@Controller('visits')
export class VisitsController {
  constructor(private readonly visitsService: VisitsService) {}

  @Get()
  async list(
    @Query() query: VisitListQueryDto,
  ): Promise<{ data: VisitListItemRecord[]; meta: PagedResult<VisitListItemRecord>['meta'] }> {
    const result = await this.visitsService.list(query);
    return { data: result.rows, meta: result.meta };
  }
  @Post()
  create(@Body() dto: CreateVisitDto): Promise<{ data: VisitAggregateRecord }> {
    return this.visitsService.create(dto);
  }

  @Get(':id')
  detail(@Param('id') rawId: string): Promise<{ data: VisitAggregateRecord }> {
    return this.visitsService.findById(parsePathId(rawId, 'VISIT_NOT_FOUND'));
  }

  @Patch(':id')
  update(@Param('id') rawId: string, @Body() dto: UpdateVisitDto): Promise<{ data: VisitAggregateRecord }> {
    return this.visitsService.update(parsePathId(rawId, 'VISIT_NOT_FOUND'), dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id') rawId: string): Promise<void> {
    await this.visitsService.remove(parsePathId(rawId, 'VISIT_NOT_FOUND'));
  }

  // ---- wave DR-52: settlements ledger -------------------------------------------------

  /** Records a confirmed settlement (never a payment); replies with fresh totals. */
  @Post(':id/adjustments')
  createAdjustment(
    @Param('id') rawId: string,
    @Body() dto: CreateAdjustmentDto,
  ): Promise<{ data: VisitAggregateRecord }> {
    return this.visitsService.createAdjustment(parsePathId(rawId, 'VISIT_NOT_FOUND'), dto);
  }

  /** Deletes one of this visit's settlements; replies with fresh totals. */
  @Delete(':id/adjustments/:adjustmentId')
  deleteAdjustment(
    @Param('id') rawId: string,
    @Param('adjustmentId') rawAdjustmentId: string,
  ): Promise<{ data: VisitAggregateRecord }> {
    return this.visitsService.deleteAdjustment(
      parsePathId(rawId, 'VISIT_NOT_FOUND'),
      parsePathId(rawAdjustmentId, 'VISIT_NOT_FOUND'),
    );
  }
}

/**
 * `/api/v1/analyses` — analysis(line-item) search joined to visit/customer
 * context (FR-SEARCH-002): rows + pagination meta + the whole-filter-set
 * `totals` aggregate (Phase 07 — A-03; wave DR-53 adds the unpriced count).
 */
@Controller('analyses')
export class AnalysesController {
  constructor(private readonly visitsService: VisitsService) {}

  @Get()
  async search(@Query() query: AnalysesSearchQueryDto): Promise<{
    data: LineItemSearchRecord[];
    meta: PagedResult<LineItemSearchRecord>['meta'];
    totals: LineItemSearchTotals;
  }> {
    const result = await this.visitsService.lineItemSearch(query);
    return { data: result.rows, meta: result.meta, totals: result.totals };
  }
}
