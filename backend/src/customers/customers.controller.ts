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
import type { CustomerRecord } from './customers.repository';
import { CustomersService } from './customers.service';
import {
  CreateCustomerDto,
  CustomerListQueryDto,
  CustomerVisitHistoryQueryDto,
  UpdateCustomerDto,
} from './customers.dto';
import type { CustomerDataEnvelope } from './customers.types';
import type { VisitListItemRecord } from '../visits/visits.repository';

/**
 * Customer endpoints (ARCHITECTURE §4 inventory; the controller performs HTTP
 * mapping only — all rules live in `CustomersService`):
 * - GET    /api/v1/customers?q&page&pageSize            (FR-CUST-006)
 * - POST   /api/v1/customers                            (FR-CUST-001/005)
 * - GET    /api/v1/customers/:id                        (FR-CUST-002)
 * - PATCH  /api/v1/customers/:id                        (FR-CUST-003/005)
 * - DELETE /api/v1/customers/:id                        (FR-CUST-008)
 * - GET    /api/v1/customers/:id/visits?page&pageSize   (FR-CUST-007)
 */
@Controller('customers')
export class CustomersController {
  constructor(private readonly customersService: CustomersService) {}

  @Get()
  async list(
    @Query() query: CustomerListQueryDto,
  ): Promise<{ data: CustomerRecord[]; meta: PagedResult<CustomerRecord>['meta'] }> {
    const result = await this.customersService.list(query);
    return { data: result.rows, meta: result.meta };
  }

  @Post()
  create(@Body() dto: CreateCustomerDto): Promise<CustomerDataEnvelope> {
    return this.customersService.create(dto);
  }

  @Get(':id')
  detail(@Param('id') rawId: string): Promise<{ data: Awaited<ReturnType<CustomersService['findById']>> }> {
    return this.customersService
      .findById(parsePathId(rawId, 'CUSTOMER_NOT_FOUND'))
      .then((data) => ({ data }));
  }

  @Patch(':id')
  update(@Param('id') rawId: string, @Body() dto: UpdateCustomerDto): Promise<CustomerDataEnvelope> {
    return this.customersService.update(parsePathId(rawId, 'CUSTOMER_NOT_FOUND'), dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id') rawId: string): Promise<void> {
    await this.customersService.remove(parsePathId(rawId, 'CUSTOMER_NOT_FOUND'));
  }

  @Get(':id/visits')
  async visitHistory(
    @Param('id') rawId: string,
    @Query() query: CustomerVisitHistoryQueryDto,
  ): Promise<{ data: VisitListItemRecord[]; meta: PagedResult<VisitListItemRecord>['meta'] }> {
    const result = await this.customersService.visitHistory(parsePathId(rawId, 'CUSTOMER_NOT_FOUND'), query);
    return { data: result.rows, meta: result.meta };
  }
}
