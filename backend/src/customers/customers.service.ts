import { Injectable } from '@nestjs/common';
import { DomainRuleError } from '../domain/errors';
import type { PagedResult } from '../common/pagination';
import { CustomersRepository, type CustomerRecord } from './customers.repository';
import {
  CustomerDetailResponse,
  CustomerWarning,
  toCustomerResponse,
  type CustomerDataEnvelope,
} from './customers.types';
import { VisitsRepository, type VisitListItemRecord } from '../visits/visits.repository';
import type { CustomerVisitHistoryQueryDto } from './customers.dto';
import { CreateCustomerDto, CustomerListQueryDto, UpdateCustomerDto } from './customers.dto';

/**
 * Customers business service (FR-CUST-001..008 server rules):
 * - duplicate-phone hint is a WARNING on create/edit, never a rejection
 *   (DECISIONS DR-03/DR-10 — two identical name+phone records stay allowed);
 * - deletion is restrict-first: a customer with visits is rejected 409
 *   `RELATED_RECORDS_EXIST` (DR-04) while the FK remains the authoritative
 *   backstop against concurrent inserts;
 * - the financial summary is derived from persisted rows only (FR-CUST-002).
 */
@Injectable()
export class CustomersService {
  constructor(
    private readonly customersRepository: CustomersRepository,
    private readonly visitsRepository: VisitsRepository,
  ) {}

  async create(dto: CreateCustomerDto): Promise<CustomerDataEnvelope> {
    const warnings = await this.duplicatePhoneWarnings(dto.phone);
    const customer = await this.customersRepository.create({ name: dto.name, phone: dto.phone });
    return withWarnings({ data: toCustomerResponse(customer) }, warnings);
  }

  async list(query: CustomerListQueryDto): Promise<PagedResult<CustomerRecord>> {
    return this.customersRepository.list({ q: query.q, page: query.page, pageSize: query.pageSize });
  }

  async findById(id: bigint): Promise<CustomerDetailResponse> {
    const customer = await this.customersRepository.findById(id);
    if (customer === null) {
      throw new DomainRuleError('CUSTOMER_NOT_FOUND', { customerId: id.toString() });
    }
    const summary = await this.customersRepository.financialSummary(id);
    if (summary === null) {
      // Defensive only: aggregates always resolve once the customer exists.
      throw new DomainRuleError('CUSTOMER_NOT_FOUND');
    }
    return { ...toCustomerResponse(customer), summary };
  }

  async update(id: bigint, dto: UpdateCustomerDto): Promise<CustomerDataEnvelope> {
    const existing = await this.customersRepository.findById(id);
    if (existing === null) {
      throw new DomainRuleError('CUSTOMER_NOT_FOUND', { customerId: id.toString() });
    }
    const nextPhone = dto.phone ?? existing.phone;
    const warnings = await this.duplicatePhoneWarnings(nextPhone, id);
    const updated = await this.customersRepository.update(id, { name: dto.name, phone: dto.phone });
    if (updated === null) {
      // Deleted between the read and the write — race window of the
      // single-operator model; reported as not-found rather than a 500.
      throw new DomainRuleError('CUSTOMER_NOT_FOUND');
    }
    return withWarnings({ data: toCustomerResponse(updated) }, warnings);
  }

  /** Restrict-first delete (FR-CUST-008, DR-04): visits → 409, otherwise removes. */
  async remove(id: bigint): Promise<void> {
    const existing = await this.customersRepository.findById(id);
    if (existing === null) {
      throw new DomainRuleError('CUSTOMER_NOT_FOUND', { customerId: id.toString() });
    }
    const visitCount = await this.customersRepository.countVisitsOf(id);
    if (visitCount > 0) {
      throw new DomainRuleError('RELATED_RECORDS_EXIST', { visitCount: String(visitCount) });
    }
    await this.customersRepository.delete(id); // FK remains the restrict backstop → P2003 → 409.
  }

  /** Newest-first paged visit history (FR-CUST-007) with per-visit financial summary. */
  async visitHistory(
    id: bigint,
    query: CustomerVisitHistoryQueryDto,
  ): Promise<PagedResult<VisitListItemRecord>> {
    const existing = await this.customersRepository.findById(id);
    if (existing === null) {
      throw new DomainRuleError('CUSTOMER_NOT_FOUND', { customerId: id.toString() });
    }
    return this.visitsRepository.list({ customerId: id, page: query.page, pageSize: query.pageSize });
  }

  /**
   * Duplicate-phone hint (FR-CUST-005, DR-03): lists matches OTHER THAN the
   * customer being edited; absent when none. Matching is on the exact stored
   * phone (shared numbers are exact duplicates, DR-03).
   */
  private async duplicatePhoneWarnings(
    phone: string,
    excludeId?: bigint,
  ): Promise<CustomerWarning[] | undefined> {
    const excludeIdString = excludeId === undefined ? undefined : excludeId.toString();
    const matches = (await this.customersRepository.findByPhone(phone)).filter(
      (row) => row.id !== excludeIdString,
    );
    if (matches.length === 0) {
      return undefined;
    }
    return [
      {
        code: 'DUPLICATE_PHONE',
        messageKey: 'DUPLICATE_PHONE',
        existingCustomers: matches.map((row) => ({ id: row.id, name: row.name })),
      },
    ];
  }
}

/** Omits the `warnings` key when there is nothing to warn about (stable shape otherwise). */
function withWarnings<T extends object>(payload: T, warnings?: CustomerWarning[]): T {
  if (warnings === undefined) {
    return payload;
  }
  return { ...payload, warnings };
}
