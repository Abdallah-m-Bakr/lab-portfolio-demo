import { Prisma } from '@prisma/client';
import { DashboardService } from './dashboard.service';
import type {
  DashboardAggregate,
  DashboardAggregateParams,
  DashboardRepository,
} from './dashboard.repository';
import type { DashboardQueryDto } from './dashboard.dto';

/**
 * Dashboard service unit tests (Phase 05 — DR-37/DR-38): validation and
 * serialization only, with the repositories mocked. The exact instants flow
 * through UNCHANGED into the repository params; window/chain violations
 * throw the stable registered codes; empty sums serialize as the truthful
 * "0.00" and day counts align with the submitted windows.
 */

const D = [
  '2026-05-04T00:00:00.000Z',
  '2026-05-05T00:00:00.000Z',
  '2026-05-06T00:00:00.000Z',
  '2026-05-07T00:00:00.000Z',
  '2026-05-08T00:00:00.000Z',
  '2026-05-09T00:00:00.000Z',
  '2026-05-10T00:00:00.000Z',
];
const END = '2026-05-11T00:00:00.000Z';

type DtoOverrides = Partial<Record<string, string | string[]>>;

function makeDto(overrides?: DtoOverrides): DashboardQueryDto {
  return {
    visitFrom: D[5] as string,
    visitToExclusive: END,
    analysesFrom: D[0] as string,
    analysesToExclusive: END,
    collectedTodayFrom: D[5] as string,
    collectedTodayToExclusive: END,
    collectedFrom: D[0] as string,
    collectedToExclusive: END,
    days: [...D],
    daysEndExclusive: END,
    ...overrides,
  } as unknown as DashboardQueryDto;
}

type RepositoryLike = Pick<DashboardRepository, 'aggregateOverview' | 'countsPerDay'>;

describe('DashboardService unit', () => {
  let aggregateParams: DashboardAggregateParams | undefined;
  let dayParams: Array<{ start: Date; endExclusive: Date }> | undefined;
  let repoReturn: DashboardAggregate;
  let counts: number[];

  const repository: RepositoryLike = {
    aggregateOverview: jest.fn(async (params: DashboardAggregateParams) => {
      aggregateParams = params;
      return (
        repoReturn ?? {
          customersTotal: 12,
          visitsToday: 3,
          analysesCount: 7,
          collectedToday: null,
          collectedInRange: null,
          outstandingTotal: new Prisma.Decimal('55.25'),
        }
      );
    }),
    countsPerDay: jest.fn(async (windows: Array<{ start: Date; endExclusive: Date }>) => {
      dayParams = windows;
      return counts ?? [0, 0, 0, 0, 0, 0, 0];
    }),
  } as unknown as RepositoryLike;

  const service = new DashboardService(repository as DashboardRepository);

  beforeEach(() => {
    aggregateParams = undefined;
    dayParams = undefined;
    counts = [0, 0, 0, 0, 0, 0, 0];
    repoReturn = {
      customersTotal: 12,
      visitsToday: 3,
      analysesCount: 7,
      collectedToday: null,
      collectedInRange: null,
      outstandingTotal: new Prisma.Decimal('55.25'),
    };
  });

  it('passes exact instants through: every window + the seven [start, nextStart) day windows', async () => {
    const dto = makeDto();
    const result = await service.overview(dto);

    // Repository receives the parsed instants unchanged by value:
    expect(aggregateParams).toEqual({
      visitFrom: new Date(D[5] as string),
      visitToExclusive: new Date(END),
      analysesFrom: new Date(D[0] as string),
      analysesToExclusive: new Date(END),
      collectedTodayFrom: new Date(D[5] as string),
      collectedTodayToExclusive: new Date(END),
      collectedFrom: new Date(D[0] as string),
      collectedToExclusive: new Date(END),
      dayWindows: D.map((start, index) => ({
        start: new Date(start),
        endExclusive: new Date(index === D.length - 1 ? END : (D[index + 1] as string)),
      })),
    });
    expect(dayParams?.length).toBe(7);
    // Money: missing sums (no payments in window) serialize as truthful "0.00".
    expect(result.data.collectedToday).toBe('0.00');
    expect(result.data.collectedInRange).toBe('0.00');
    expect(result.data.outstandingTotal).toBe('55.25');
    expect(result.data.customersTotal).toBe(12);
    expect(result.data.visitsToday).toBe(3);
    expect(result.data.analysesCount).toBe(7);
    expect(result.data.days).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  it('last day window ends exactly at daysEndExclusive (client calendar honored, DR-38)', async () => {
    await service.overview(makeDto());
    const windows = dayParams;
    if (windows === undefined) {
      throw new Error('day windows were not captured');
    }
    const last = windows[windows.length - 1];
    if (last === undefined) {
      throw new Error('day windows too small');
    }
    expect(last.endExclusive.getTime()).toBe(new Date(END).getTime());
    const first = windows[0];
    if (first === undefined) {
      throw new Error('day windows too small');
    }
    expect(first.start.getTime()).toBe(new Date(D[0] as string).getTime());
    // Adjacency: day i ends exactly where day i+1 starts (ms-exact, DR-38).
    for (let index = 0; index < windows.length - 1; index += 1) {
      const current = windows[index];
      const next = windows[index + 1];
      if (current === undefined || next === undefined) {
        throw new Error('day windows too small');
      }
      expect(current.endExclusive.getTime()).toBe(next.start.getTime());
    }
  });

  it('reversed pair → DATE_RANGE_ORDER', async () => {
    await expect(service.overview(makeDto({ visitFrom: END }))).rejects.toMatchObject({
      code: 'DATE_RANGE_ORDER',
    });
  });

  it('equal bounds → DATE_RANGE_ORDER (strictly increasing required)', async () => {
    await expect(service.overview(makeDto({ collectedToExclusive: D[0] as string }))).rejects.toMatchObject({
      code: 'DATE_RANGE_ORDER',
    });
  });

  it('malformed instant → DATE_RANGE_INVALID_INSTANT', async () => {
    await expect(service.overview(makeDto({ analysesToExclusive: '2026-05-11' }))).rejects.toMatchObject({
      code: 'DATE_RANGE_INVALID_INSTANT',
    });
  });

  it('non-increasing chain → DATE_RANGE_ORDER', async () => {
    await expect(
      service.overview(makeDto({ days: [...D.slice(0, 6), D[5] as string] })),
    ).rejects.toMatchObject({ code: 'DATE_RANGE_ORDER' });
  });

  it('daysEndExclusive not after the last day → DATE_RANGE_ORDER', async () => {
    await expect(service.overview(makeDto({ daysEndExclusive: D[0] as string }))).rejects.toMatchObject({
      code: 'DATE_RANGE_ORDER',
    });
  });

  it('real sums serialize with exact 2-decimal DR-14 strings', async () => {
    repoReturn = {
      customersTotal: 12,
      visitsToday: 3,
      analysesCount: 7,
      collectedToday: new Prisma.Decimal('190'),
      collectedInRange: new Prisma.Decimal('235.5'),
      outstandingTotal: new Prisma.Decimal('195.75'),
    };
    const result = await service.overview(makeDto());
    expect(result.data.collectedToday).toBe('190.00');
    expect(result.data.collectedInRange).toBe('235.50');
    expect(result.data.outstandingTotal).toBe('195.75');
  });
});
