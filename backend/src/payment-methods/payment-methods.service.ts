import { Injectable } from '@nestjs/common';
import { DomainRuleError } from '../domain/errors';
import { PaymentMethodsRepository, type PaymentMethodRow } from './payment-methods.repository';
import type { PaymentMethodEnvelope } from './payment-methods.types';
import type { CreatePaymentMethodDto } from './payment-methods.dto';

/**
 * Payment-methods service (FR-PAY-003 / DR-07 rev — operator-extensible
 * reference data). Rules recorded in DECISIONS DR-42:
 * - the operator submits only the visible `name` (trimmed, 1..64 chars,
 *   unique — a duplicated label would render two indistinguishable options);
 * - the stable machine `code` is derived server-side: ASCII-alphanumeric
 *   initials of the name when possible, otherwise an opaque `PM-…` code; a
 *   collision is suffixed (`-2`, `-3`, …). Codes are never edited afterwards,
 *   so every payment keeps its method reference stable;
 * - there is NO delete/deactivate surface in v1: methods are referenced by
 *   financial rows (schema-enforced FK restrict), and history is never
 *   re-attached to a new label.
 */
@Injectable()
export class PaymentMethodsService {
  constructor(private readonly repository: PaymentMethodsRepository) {}

  list(): Promise<{ data: PaymentMethodRow[] }> {
    return this.repository.list().then((data) => ({ data }));
  }

  async create(dto: CreatePaymentMethodDto): Promise<PaymentMethodEnvelope> {
    const name = dto.name;
    const existing = await this.repository.findByName(name);
    if (existing !== null) {
      throw new DomainRuleError('PAYMENT_METHOD_NAME_TAKEN', { name });
    }
    const row = await this.createWithUniqueCode(name);
    return { data: this.toResponse(row) };
  }

  /**
   * Derive the base code from the label's ASCII characters; fall back to an
   * opaque time-derived code for non-Latin labels (the majority case —
   * operator labels are Arabic). Suffix retries handle rare collisions.
   */
  private async createWithUniqueCode(name: string): Promise<PaymentMethodRow> {
    const base = deriveMethodCode(name);
    for (let suffix = 1; suffix <= 8; suffix += 1) {
      const code = suffix === 1 ? base : `${base}-${suffix}`;
      if ((await this.repository.findByCode(code)) !== null) {
        continue;
      }
      try {
        return await this.repository.create(name, code);
      } catch (error) {
        if (error instanceof DomainRuleError || (error as { code?: string })?.code !== 'P2002') {
          throw error;
        }
        // Concurrent insert took the code: try the next suffix.
      }
    }
    throw new DomainRuleError('PAYMENT_METHOD_CODE_EXHAUSTED', { name });
  }

  private toResponse(row: PaymentMethodRow) {
    return {
      id: row.id,
      code: row.code,
      name: row.name,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}

/** Max length of the derived ASCII code base. */
const CODE_MAX_LENGTH = 24;

export function deriveMethodCode(name: string): string {
  const ascii = name
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase()
    .slice(0, CODE_MAX_LENGTH);
  if (ascii.length >= 3) {
    return ascii;
  }
  // Opaque, monotonic-enough fallback (e.g. Arabic labels): `PM-<base36 ts>`.
  return `PM-${Date.now().toString(36).toUpperCase()}`;
}
