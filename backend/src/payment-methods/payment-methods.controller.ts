import { Body, Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { PaymentMethodsService } from './payment-methods.service';
// NOTE: runtime value import (never `import type`) — the ValidationPipe binds
// `@Body` handlers to the DTO class via reflect-metadata (DR-30).
import { CreatePaymentMethodDto } from './payment-methods.dto';
import type { PaymentMethodEnvelope, PaymentMethodRecord } from './payment-methods.types';

/**
 * Payment-method management endpoints (Phase 06 — FR-PAY-003 / DR-07 rev):
 * - GET  /api/v1/payment-methods  (the full reference set, id order)
 * - POST /api/v1/payment-methods  (operator "Add Payment Method"; name-only)
 *
 * `POST` returns 201 with the created record; duplicate names reject
 * 422 `PAYMENT_METHOD_NAME_TAKEN` (stable code, DR-13 envelope).
 */
@Controller('payment-methods')
export class PaymentMethodsController {
  constructor(private readonly paymentMethodsService: PaymentMethodsService) {}

  @Get()
  list(): Promise<{ data: PaymentMethodRecord[] }> {
    return this.paymentMethodsService.list();
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(@Body() dto: CreatePaymentMethodDto): Promise<PaymentMethodEnvelope> {
    return this.paymentMethodsService.create(dto);
  }
}
