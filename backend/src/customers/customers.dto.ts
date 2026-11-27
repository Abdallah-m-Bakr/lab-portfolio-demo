import { IsNotEmpty, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { PagedQueryDto } from '../common/validation/paged-query.dto';
import { trimIfString } from '../common/validation/transforms';
import { IsEgyptianMobile, IsPersonName } from '../common/validation/egyptian-rules';

/**
 * Customer DTOs (FR-CUST-001/003/005/006 + QA6 input-validation DR-71):
 * - name: required, 1..255 after trim, AND a person-name content rule — at
 *   least one letter (any language), never starting with a digit, never a
 *   digits/punctuation-only value (Arabic + Latin names, spaces and
 *   reasonable punctuation stay welcome);
 * - phone: required — the operator-mandated Egyptian mobile semantics
 *   (11 digits, 01[0125]…; `+20`/`0020` international shapes accepted and
 *   understood; loose separators tolerated). The value is STORED AS TYPED
 *   (historical behavior preserved; duplicate-phone matching unchanged —
 *   shared phones remain a WARNING, never a rejection, DR-03);
 * - list filters: `q` = free text (name OR phone contains, FR-CUST-006/DR-15).
 */

const NAME_REQUIRED = 'NAME_REQUIRED';
const NAME_LENGTH = 'NAME_LENGTH';
const NAME_TYPE = 'NAME_INVALID_TYPE';
const PHONE_REQUIRED = 'PHONE_REQUIRED';
const PHONE_FORMAT = 'PHONE_FORMAT';
const PHONE_TYPE = 'PHONE_INVALID_TYPE';

/** DR-02 (character gate): digits plus optional `+ - ( )` separators/spaces,
 * 1..32 after trim — the semantic Egyptian rule runs on top of this. */
export const CUSTOMER_PHONE_PATTERN = /^[0-9+()\- ]{1,32}$/;

export class CreateCustomerDto {
  @Transform(trimIfString)
  @IsString({ message: NAME_TYPE })
  @IsNotEmpty({ message: NAME_REQUIRED })
  @Length(1, 255, { message: NAME_LENGTH })
  @IsPersonName()
  name!: string;

  @Transform(trimIfString)
  @IsString({ message: PHONE_TYPE })
  @IsNotEmpty({ message: PHONE_REQUIRED })
  @Length(1, 32, { message: 'PHONE_LENGTH' })
  @Matches(CUSTOMER_PHONE_PATTERN, { message: PHONE_FORMAT })
  @IsEgyptianMobile()
  phone!: string;
}

export class UpdateCustomerDto {
  @IsOptional()
  @Transform(trimIfString)
  @IsString({ message: NAME_TYPE })
  @IsNotEmpty({ message: NAME_REQUIRED })
  @MaxLength(255, { message: NAME_LENGTH })
  @IsPersonName()
  name?: string;

  @IsOptional()
  @Transform(trimIfString)
  @IsString({ message: PHONE_TYPE })
  @IsNotEmpty({ message: PHONE_REQUIRED })
  @Length(1, 32, { message: 'PHONE_LENGTH' })
  @Matches(CUSTOMER_PHONE_PATTERN, { message: PHONE_FORMAT })
  @IsEgyptianMobile()
  phone?: string;
}

export class CustomerListQueryDto extends PagedQueryDto {
  /** Name/phone contains probe (case-insensitive; empty/blank = unfiltered). */
  @IsOptional()
  @IsString({ message: 'Q_INVALID_TYPE' })
  @MaxLength(255)
  q?: string;
}

/** `GET /customers/:id/visits` — history is paged only (no other filters). */
export class CustomerVisitHistoryQueryDto extends PagedQueryDto {}
