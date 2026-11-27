import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { idToString } from '../common/decimal';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Payment-methods repository (FR-PAY-003 / DR-07 rev): read-only listing of
 * the operator-extensible reference table plus the additive `create` path.
 * There is intentionally NO delete/deactivate here in Phase 06 — methods are
 * referenced by financial records (FK `on delete: Restrict`), and removing or
 * deactivating reference data that carries history is not a v1 surface; the
 * restrictions stay schema-enforced.
 */

@Injectable()
export class PaymentMethodsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Full active set (all persisted methods), stable order: id (creation) asc. */
  list(): Promise<PaymentMethodRow[]> {
    return this.prisma.paymentMethod
      .findMany({ orderBy: { id: 'asc' } })
      .then((rows) => rows.map((row) => this.mapRow(row)));
  }

  create(name: string, code: string): Promise<PaymentMethodRow> {
    return this.prisma.paymentMethod.create({ data: { name, code } }).then((row) => this.mapRow(row));
  }

  /** Name is unique by business rule (DR-42), not by a DB index. */
  findByName(name: string): Promise<PaymentMethodRow | null> {
    return this.prisma.paymentMethod
      .findFirst({ where: { name } })
      .then((row) => (row === null ? null : this.mapRow(row)));
  }

  findByCode(code: string): Promise<PaymentMethodRow | null> {
    return this.prisma.paymentMethod
      .findUnique({ where: { code } })
      .then((row) => (row === null ? null : this.mapRow(row)));
  }

  private mapRow(row: Prisma.PaymentMethodGetPayload<Record<string, never>>): PaymentMethodRow {
    return {
      id: idToString(row.id),
      code: row.code,
      name: row.name,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}

export interface PaymentMethodRow {
  id: string;
  code: string;
  name: string;
  createdAt: Date;
  updatedAt: Date;
}
