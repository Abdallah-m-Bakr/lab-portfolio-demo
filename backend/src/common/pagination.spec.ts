import { buildPageMeta, normalizePagination } from './pagination';

describe('normalizePagination (SRS §1.4 pagination + FR-SEARCH-006 clamping)', () => {
  it.each([
    { name: 'undefined input → defaults', input: undefined, page: 1, pageSize: 20 },
    { name: 'null values → defaults', input: { page: null, pageSize: null }, page: 1, pageSize: 20 },
    { name: 'garbage strings → defaults', input: { page: 'abc', pageSize: 'NaN!' }, page: 1, pageSize: 20 },
    { name: 'string numerics parse', input: { page: '3', pageSize: '7' }, page: 3, pageSize: 7 },
    { name: 'zero page clamps to 1', input: { page: 0 }, page: 1, pageSize: 20 },
    { name: 'negative page clamps to 1', input: { page: -5 }, page: 1, pageSize: 20 },
    { name: 'fractional page truncates', input: { page: 2.9 }, page: 2, pageSize: 20 },
    { name: 'zero pageSize clamps to minimum 1', input: { pageSize: 0 }, page: 1, pageSize: 1 },
    { name: 'negative pageSize clamps to minimum 1', input: { pageSize: -10 }, page: 1, pageSize: 1 },
    {
      name: 'pageSize above 100 clamps to 100 (never errors)',
      input: { pageSize: 500 },
      page: 1,
      pageSize: 100,
    },
    {
      name: 'client-forced huge pageSize clamps (FR-SEARCH-006)',
      input: { pageSize: '999999' },
      page: 1,
      pageSize: 100,
    },
    {
      name: 'infinite value falls back to default',
      input: { pageSize: Number.POSITIVE_INFINITY },
      page: 1,
      pageSize: 20,
    },
    {
      name: 'boundary maximum pageSize 100 is honored',
      input: { page: 4, pageSize: 100 },
      page: 4,
      pageSize: 100,
    },
  ])('$name', ({ input, page, pageSize }) => {
    const result = normalizePagination(input);
    expect(result.page).toBe(page);
    expect(result.pageSize).toBe(pageSize);
    expect(result.skip).toBe((page - 1) * pageSize);
    expect(result.take).toBe(pageSize);
  });
});

describe('buildPageMeta (SRS §1.4 envelope)', () => {
  it.each([
    { total: 0, page: 1, pageSize: 20, expectedTotalPages: 1 },
    { total: 19, page: 1, pageSize: 20, expectedTotalPages: 1 },
    { total: 20, page: 1, pageSize: 20, expectedTotalPages: 1 },
    { total: 21, page: 1, pageSize: 20, expectedTotalPages: 2 },
    { total: 45, page: 2, pageSize: 20, expectedTotalPages: 3 },
    { total: 100, page: 1, pageSize: 100, expectedTotalPages: 1 },
  ])('total=$total page=$page pageSize=$pageSize → totalPages=$expectedTotalPages', (params) => {
    expect(buildPageMeta(params.total, { page: params.page, pageSize: params.pageSize })).toEqual({
      page: params.page,
      pageSize: params.pageSize,
      total: params.total,
      totalPages: params.expectedTotalPages,
    });
  });

  it('adversarial: negative/NaN totals never produce negative pages', () => {
    expect(buildPageMeta(-7, { page: 1, pageSize: 20 })).toMatchObject({ total: 0, totalPages: 1 });
    expect(buildPageMeta(Number.NaN, { page: 1, pageSize: 20 })).toMatchObject({ total: 0, totalPages: 1 });
  });
});
