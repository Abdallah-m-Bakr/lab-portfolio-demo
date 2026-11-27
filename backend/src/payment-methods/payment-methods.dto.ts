import { IsNotEmpty, IsString, Length } from 'class-validator';
import { Transform } from 'class-transformer';
import { trimIfString } from '../common/validation/transforms';

/**
 * Payment-method management DTOs (FR-PAY-003 / DR-07 rev).
 *
 * The operator supplies ONLY the visible label (`name`). The stable machine
 * `code` is derived server-side (see payment-methods.service) — payments keep
 * referencing the record by that code, so no schema redesign or migration is
 * ever needed when methods are added at runtime (DR-07 rev).
 */

const NAME_REQUIRED = 'PAYMENT_METHOD_NAME_REQUIRED';
const NAME_LENGTH = 'PAYMENT_METHOD_NAME_LENGTH';

export class CreatePaymentMethodDto {
  /** Operator-facing label (Arabic or English), unique among methods. */
  @Transform(trimIfString)
  @IsString()
  @IsNotEmpty({ message: NAME_REQUIRED })
  @Length(1, 64, { message: NAME_LENGTH })
  name!: string;
}
