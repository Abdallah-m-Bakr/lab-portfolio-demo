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
import type { PagedResult } from '../common/pagination';
import { PaymentsService } from './payments.service';
// NOTE: runtime value import (never `import type`) — the ValidationPipe binds
// `@Body`/`@Query` handlers to the DTO classes via reflect-metadata, so the
// class-validators must be registered when these controllers load.
import { CreatePaymentDto, PaymentsListQueryDto, UpdatePaymentDto } from './payments.dto';
import type { PaymentRecord, PaymentWithVisitContextRecord } from './payments.repository';
import type { PaymentMutationDataEnvelope, PaymentSubmissionDataEnvelope } from './payments.types';

/**
 * Payment endpoints (ARCHITECTURE §4 inventory — FR-PAY-001..009):
 * - POST   /api/v1/visits/:visitId/payments  (transactional create, balance rule)
 * - GET    /api/v1/visits/:visitId/payments  (FR-PAY-004, newest first)
 * - GET    /api/v1/payments?from&to&page&pageSize (FR-SEARCH-004)
 * - PATCH  /api/v1/payments/:id             (FR-PAY-005, balance rule sans self)
 * - DELETE /api/v1/payments/:id             (FR-PAY-006)
 */
@Controller()
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post('visits/:visitId/payments')
  createForVisit(
    @Param('visitId') visitId: string,
    @Body() dto: CreatePaymentDto,
  ): Promise<PaymentMutationDataEnvelope | PaymentSubmissionDataEnvelope> {
    return this.paymentsService.createForVisit(visitId, dto);
  }

  @Get('visits/:visitId/payments')
  listForVisit(@Param('visitId') visitId: string): Promise<{ data: PaymentRecord[] }> {
    return this.paymentsService.listForVisit(visitId);
  }

  @Get('payments')
  async listRange(@Query() dto: PaymentsListQueryDto): Promise<{
    data: PaymentWithVisitContextRecord[];
    meta: PagedResult<PaymentWithVisitContextRecord>['meta'];
  }> {
    const result = await this.paymentsService.listRange(dto);
    return { data: result.rows, meta: result.meta };
  }

  @Patch('payments/:id')
  update(@Param('id') rawId: string, @Body() dto: UpdatePaymentDto): Promise<PaymentMutationDataEnvelope> {
    return this.paymentsService.update(rawId, dto);
  }

  @Delete('payments/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id') rawId: string): Promise<void> {
    await this.paymentsService.remove(rawId);
  }
}
