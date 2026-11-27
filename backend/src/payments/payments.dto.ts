import { IsInstantString, IsMoneyString, stableMessage } from '../common/validation/validators';
import { PagedQueryDto } from '../common/validation/paged-query.dto';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsNotEmpty,
  IsOptional,
  IsString,
  Length,
  Matches,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { trimIfString } from '../common/validation/transforms';

/**
 * Payment DTOs (FR-PAY-001..008):
 * - amount: exact 2-decimal money string; `> 0` and ≤ outstanding are enforced
 *   in the locked transaction (`PAYMENT_AMOUNT_NOT_POSITIVE` /
 *   `PAYMENT_EXCEEDS_BALANCE` with the maximal allowed amount);
 * - method: the STABLE payment-method reference code (DR-07 rev) — unknown
 *   codes reject 422 `PAYMENT_METHOD_NOT_FOUND` (FR-PAY-003, never free text);
 * - `paidAt` optional (default server `now()`), future instants reject (DR-20);
 * - list filters: `from`/`to` paidAt instants (FR-SEARCH-004 pair semantics).
 *
 * Completion wave (DR-68/DR-69) — two mutually exclusive create shapes:
 * - single (legacy, byte-identical): `{ amount, methodCode, paidAt? }`;
 * - mixed split: `{ amount, splits: [{amount, methodCode, paidAt?}...] }` —
 *   the top-level `amount` is the TRANSACTION TOTAL and Σ(splits[].amount)
 *   must equal it EXACTLY (422 `PAYMENT_SPLIT_SUM_MISMATCH`); sending
 *   `methodCode` together with `splits` (or a bad splits array) is 422
 *   `PAYMENT_SPLIT_INVALID`. Both shapes accept an optional `clientRequestId`
 *   (1..64 chars): a retried POST with the same key replays the ORIGINAL
 *   result (never a second charge, DR-69).
 */

const METHOD_REQUIRED = 'METHOD_REQUIRED';
const METHOD_FORMAT = 'METHOD_LENGTH';
const INSTANT_KEY = 'INVALID_INSTANT';
const REQUEST_ID_FORMAT = 'CLIENT_REQUEST_ID_LENGTH';

/** Maximal number of method portions in one mixed submission (bounded payload). */
export const MAX_PAYMENT_SPLITS = 10;

export class PaymentSplitDto {
  @IsMoneyString(stableMessage('MONEY_MALFORMED'))
  amount!: string;

  @IsString()
  @IsNotEmpty({ message: METHOD_REQUIRED })
  @Length(1, 64, { message: METHOD_FORMAT })
  methodCode!: string;

  @IsOptional()
  @IsInstantString(stableMessage(INSTANT_KEY))
  paidAt?: string;
}

export class CreatePaymentDto {
  /** Transaction amount: the single payment (legacy shape) or the mixed
   * transaction total (Σ portions must equal it exactly — service rule). */
  @IsMoneyString(stableMessage('MONEY_MALFORMED'))
  amount!: string;

  /** Legacy single-method field. Required when `splits` is absent; FORBIDDEN
   * together with `splits` (service throws 422 PAYMENT_SPLIT_INVALID). */
  @ValidateIf((o) => o.splits === undefined)
  @IsString()
  @IsNotEmpty({ message: METHOD_REQUIRED })
  @Length(1, 64, { message: METHOD_FORMAT })
  methodCode?: string;

  /** Single-path payment instant (default server now(); future rejects). */
  @IsOptional()
  @IsInstantString(stableMessage(INSTANT_KEY))
  paidAt?: string;

  /** Mixed-payment portions: 1..MAX_PAYMENT_SPLITS rows, each a positive
   * amount on a real method; Σ amounts must equal `amount` exactly. */
  @IsOptional()
  @IsArray({ message: 'PAYMENT_SPLIT_INVALID' })
  @ArrayMinSize(1, { message: 'PAYMENT_SPLIT_INVALID' })
  @ArrayMaxSize(MAX_PAYMENT_SPLITS, { message: 'PAYMENT_SPLIT_INVALID' })
  @ValidateNested({ each: true })
  @Type(() => PaymentSplitDto)
  splits?: PaymentSplitDto[];

  /** DR-69 idempotency key (1..64 chars after trim, no whitespace). */
  @IsOptional()
  @Transform(trimIfString)
  @IsString()
  @Length(1, 64, { message: REQUEST_ID_FORMAT })
  @Matches(/^[^\s]+$/, { message: REQUEST_ID_FORMAT })
  clientRequestId?: string;
}

export class UpdatePaymentDto {
  @IsOptional()
  @IsMoneyString(stableMessage('MONEY_MALFORMED'))
  amount?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: METHOD_REQUIRED })
  @Length(1, 64, { message: METHOD_FORMAT })
  methodCode?: string;

  @IsOptional()
  @IsInstantString(stableMessage(INSTANT_KEY))
  paidAt?: string;
}

export class PaymentsListQueryDto extends PagedQueryDto {
  @IsOptional()
  @IsInstantString(stableMessage(INSTANT_KEY))
  from?: string;

  @IsOptional()
  @IsInstantString(stableMessage(INSTANT_KEY))
  to?: string;
}
