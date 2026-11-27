import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DomainRuleError } from '../domain/errors';
import { toMoneyString } from '../common/decimal';
import type { DashboardQueryDto } from './dashboard.dto';
import { DashboardRepository, type DashboardAggregateParams } from './dashboard.repository';

/**
 * Dashboard service (Phase 05 — DR-37/DR-38). The service is the VALIDATION
 * and SERIALIZATION boundary only — it computes no figures, owns no client
 * totals, and never invents data:
 *
 * - every window pair must be strictly ordered (`from < toExclusive`);
 * - the seven chart day windows must form one strictly increasing chain
 *   ending exactly at `daysEndExclusive` (day i counted as [days[i], days[i+1]));
 * - money figures are serialized as exact DR-14 strings; a missing `_sum`
 *   (no payments in the window) serializes as the truthful "0.00" — a real
 *   zero of the aggregate over that window, never a fabricated figure;
 * - every violation reuses the stable registry codes (`DATE_RANGE_*`,
 *   mapping through the §1.4 filter — never silent filtering).
 */
@Injectable()
export class DashboardService {
  constructor(private readonly dashboardRepository: DashboardRepository) {}

  async overview(dto: DashboardQueryDto): Promise<{
    data: {
      customersTotal: number;
      visitsToday: number;
      analysesCount: number;
      collectedToday: string;
      collectedInRange: string;
      outstandingTotal: string;
      days: number[];
    };
  }> {
    const params = this.resolveParams(dto);
    const aggregate = await this.dashboardRepository.aggregateOverview(params);
    const days = await this.dashboardRepository.countsPerDay(params.dayWindows);

    return {
      data: {
        customersTotal: aggregate.customersTotal,
        visitsToday: aggregate.visitsToday,
        analysesCount: aggregate.analysesCount,
        collectedToday: toMoneyString(aggregate.collectedToday ?? new Prisma.Decimal(0)),
        collectedInRange: toMoneyString(aggregate.collectedInRange ?? new Prisma.Decimal(0)),
        outstandingTotal: toMoneyString(aggregate.outstandingTotal),
        days,
      },
    };
  }

  /** Validates the DR-38 window/chain contract and builds exact instant params. */
  private resolveParams(dto: DashboardQueryDto): DashboardAggregateParams {
    const visitRange = this.resolvePair(dto.visitFrom, dto.visitToExclusive);
    const analysesRange = this.resolvePair(dto.analysesFrom, dto.analysesToExclusive);
    const collectedTodayRange = this.resolvePair(dto.collectedTodayFrom, dto.collectedTodayToExclusive);
    const collectedRange = this.resolvePair(dto.collectedFrom, dto.collectedToExclusive);

    const days = dto.days.map((value) => this.parseInstant(value));
    let previous = days[0];
    for (let index = 1; index < days.length; index += 1) {
      const current = days[index] as Date;
      if (previous === undefined || current.getTime() <= previous.getTime()) {
        throw new DomainRuleError('DATE_RANGE_ORDER');
      }
      previous = current;
    }
    if (previous === undefined) {
      throw new DomainRuleError('DAYS_INCOMPLETE');
    }
    const daysEndExclusive = this.parseInstant(dto.daysEndExclusive);
    const lastDay = days[days.length - 1] as Date;
    if (lastDay.getTime() >= daysEndExclusive.getTime()) {
      throw new DomainRuleError('DATE_RANGE_ORDER');
    }

    const dayWindows = days.map((start, index) => {
      const endExclusive = index === days.length - 1 ? daysEndExclusive : (days[index + 1] as Date);
      return { start, endExclusive };
    });

    return {
      visitFrom: visitRange.from,
      visitToExclusive: visitRange.toExclusive,
      analysesFrom: analysesRange.from,
      analysesToExclusive: analysesRange.toExclusive,
      collectedTodayFrom: collectedTodayRange.from,
      collectedTodayToExclusive: collectedTodayRange.toExclusive,
      collectedFrom: collectedRange.from,
      collectedToExclusive: collectedRange.toExclusive,
      dayWindows,
    };
  }

  /** Non-optional pair resolution with strict order validation (upper bound EXCLUSIVE). */
  private resolvePair(fromRaw: string, toExclusiveRaw: string): { from: Date; toExclusive: Date } {
    const from = this.parseInstant(fromRaw);
    const toExclusive = this.parseInstant(toExclusiveRaw);
    if (from.getTime() >= toExclusive.getTime()) {
      throw new DomainRuleError('DATE_RANGE_ORDER');
    }
    return { from, toExclusive };
  }

  /** Global ISO-8601 instant guard (timezone REQUIRED — the DTO pre-validates this too). */
  private parseInstant(value: string): Date {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.test(value)) {
      throw new DomainRuleError('DATE_RANGE_INVALID_INSTANT');
    }
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      throw new DomainRuleError('DATE_RANGE_INVALID_INSTANT');
    }
    return parsed;
  }
}
