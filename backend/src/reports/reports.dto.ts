import { IsBooleanString, IsOptional, IsString } from 'class-validator';
import { Transform } from 'class-transformer';
import { IsInstantString, stableMessage } from '../common/validation/validators';
import { trimIfString } from '../common/validation/transforms';
import { PagedQueryDto } from '../common/validation/paged-query.dto';

/**
 * /reports query DTOs (ARCHITECTURE §4 endpoint inventory):
 * - `/reports/summary?visitFrom&visitTo&payFrom&payTo` — two independent axes,
 *   each a pair, each inclusive on both ends (SRS §1.4, DECISIONS DR-08);
 * - `/reports/outstanding?from&to&includeFullyPaid&page&pageSize` — a visitAt
 *   window on the open-balance listing (FR-REPORT-005); zero-outstanding visits
 *   are excluded unless the operator passes the include flag.
 *
 * Timestamp fields must be absolute ISO-8601 instants (timezone required);
 * incomplete/invalid ranges are rejected by `ReportsService` with the stable
 * `DATE_RANGE_*` codes — never silently ignored.
 */

const INVALID_INSTANT_KEY = 'INVALID_INSTANT';

export class ReportsSummaryQueryDto {
  /** Visit-axis lower bound — absolute ISO-8601 instant. */
  @IsOptional()
  @Transform(trimIfString)
  @IsString()
  @IsInstantString(stableMessage(INVALID_INSTANT_KEY))
  visitFrom?: string;

  /** Visit-axis upper bound — absolute ISO-8601 instant (inclusive). */
  @IsOptional()
  @Transform(trimIfString)
  @IsString()
  @IsInstantString(stableMessage(INVALID_INSTANT_KEY))
  visitTo?: string;

  /** Payment-axis lower bound — absolute ISO-8601 instant. */
  @IsOptional()
  @Transform(trimIfString)
  @IsString()
  @IsInstantString(stableMessage(INVALID_INSTANT_KEY))
  payFrom?: string;

  /** Payment-axis upper bound — absolute ISO-8601 instant (inclusive). */
  @IsOptional()
  @Transform(trimIfString)
  @IsString()
  @IsInstantString(stableMessage(INVALID_INSTANT_KEY))
  payTo?: string;
}

export class AnalysesReportQueryDto {
  /** Visit-axis lower bound — absolute ISO-8601 instant (optional = all-time). */
  @IsOptional()
  @Transform(trimIfString)
  @IsString()
  @IsInstantString(stableMessage(INVALID_INSTANT_KEY))
  from?: string;

  /** Visit-axis upper bound — absolute ISO-8601 instant (inclusive). */
  @IsOptional()
  @Transform(trimIfString)
  @IsString()
  @IsInstantString(stableMessage(INVALID_INSTANT_KEY))
  to?: string;
}

export class OutstandingQueryDto extends PagedQueryDto {
  /** VisitAt window lower bound — absolute ISO-8601 instant. */
  @IsOptional()
  @Transform(trimIfString)
  @IsString()
  @IsInstantString(stableMessage(INVALID_INSTANT_KEY))
  from?: string;

  /** VisitAt window upper bound — absolute ISO-8601 instant (inclusive). */
  @IsOptional()
  @Transform(trimIfString)
  @IsString()
  @IsInstantString(stableMessage(INVALID_INSTANT_KEY))
  to?: string;

  /** `"true"`/`"false"` — when true, fully-paid (zero-outstanding) visits list too. */
  @IsOptional()
  @IsBooleanString()
  includeFullyPaid?: 'true' | 'false' | boolean;
}
