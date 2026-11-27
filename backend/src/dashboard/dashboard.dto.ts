import { ArrayMaxSize, ArrayMinSize, IsArray, IsNotEmpty } from 'class-validator';
import { IsInstantString, stableMessage } from '../common/validation/validators';
import { BaseQueryDto } from '../common/validation/query-dto';

/**
 * `GET /api/v1/dashboard` query DTO — DR-38. Every window is supplied by the
 * client (browser-local calendar per SRS §1.4/DR-08) as strict absolute
 * ISO-8601 instants, and the dashboard's exclusive upper bounds follow the
 * visits-repository name convention (`*ToExclusive`) so the client-provided
 * day bounds are used exactly, without a truncation round-trip.
 *
 * The DTO extends `BaseQueryDto` (marker) so the global validation factory
 * classifies these failures as QUERY violations → 422 (FR-SEARCH-005/A-19);
 * missing instant members reject as REQUIRED, malformed values as
 * INVALID_INSTANT, and a missing/mis-typed `days` array as DAYS_INVALID_TYPE.
 */
const INVALID_INSTANT_KEY = 'INVALID_INSTANT';
const REQUIRED_KEY = 'REQUIRED';
const DAYS_LEN_KEY = 'DAYS_INCOMPLETE';
const DAYS_TYPE_KEY = 'DAYS_INVALID_TYPE';

export class DashboardQueryDto extends BaseQueryDto {
  /** KPI "visits today" — visitAt window lower bound (inclusive). */
  @IsNotEmpty({ message: REQUIRED_KEY })
  @IsInstantString(stableMessage(INVALID_INSTANT_KEY))
  visitFrom!: string;

  /** KPI "visits today" — visitAt window upper bound (exclusive instant). */
  @IsNotEmpty({ message: REQUIRED_KEY })
  @IsInstantString(stableMessage(INVALID_INSTANT_KEY))
  visitToExclusive!: string;

  /** KPI "analyses" — visitAt window lower bound (inclusive). */
  @IsNotEmpty({ message: REQUIRED_KEY })
  @IsInstantString(stableMessage(INVALID_INSTANT_KEY))
  analysesFrom!: string;

  /** KPI "analyses" — visitAt window upper bound (exclusive instant). */
  @IsNotEmpty({ message: REQUIRED_KEY })
  @IsInstantString(stableMessage(INVALID_INSTANT_KEY))
  analysesToExclusive!: string;

  /** KPI "collected today" — paidAt window lower bound (inclusive). */
  @IsNotEmpty({ message: REQUIRED_KEY })
  @IsInstantString(stableMessage(INVALID_INSTANT_KEY))
  collectedTodayFrom!: string;

  /** KPI "collected today" — paidAt window upper bound (exclusive instant). */
  @IsNotEmpty({ message: REQUIRED_KEY })
  @IsInstantString(stableMessage(INVALID_INSTANT_KEY))
  collectedTodayToExclusive!: string;

  /** KPI "collections in range" — paidAt window lower bound (inclusive). */
  @IsNotEmpty({ message: REQUIRED_KEY })
  @IsInstantString(stableMessage(INVALID_INSTANT_KEY))
  collectedFrom!: string;

  /** KPI "collections in range" — paidAt window upper bound (exclusive instant). */
  @IsNotEmpty({ message: REQUIRED_KEY })
  @IsInstantString(stableMessage(INVALID_INSTANT_KEY))
  collectedToExclusive!: string;

  /** Seven local day-start instants (oldest → newest) for the chart; day i counted as [days[i], days[i+1]). */
  @IsArray({ message: DAYS_TYPE_KEY })
  @ArrayMinSize(7, { message: DAYS_LEN_KEY })
  @ArrayMaxSize(7, { message: DAYS_LEN_KEY })
  @IsInstantString({ each: true, ...stableMessage(INVALID_INSTANT_KEY) })
  days!: string[];

  /** Exclusive end of the last chart day = start of the day after today. */
  @IsNotEmpty({ message: REQUIRED_KEY })
  @IsInstantString(stableMessage(INVALID_INSTANT_KEY))
  daysEndExclusive!: string;
}
