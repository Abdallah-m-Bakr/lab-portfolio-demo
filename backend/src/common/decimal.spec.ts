import { Prisma } from '@prisma/client';
import { MoneyParseError, idToString, toDecimal, toMoneyString } from './decimal';

describe('toMoneyString (DR-14 exact serialization)', () => {
  it.each([
    { value: '123.45', expected: '123.45' },
    { value: '0.1', expected: '0.10' },
    { value: '0', expected: '0.00' },
    { value: '1234.5', expected: '1234.50' },
    { value: '999999999.99', expected: '999999999.99' },
    { value: '-12.50', expected: '-12.50' },
    { value: new Prisma.Decimal('123.45'), expected: '123.45' },
    { value: new Prisma.Decimal('0.1'), expected: '0.10' },
  ])('$value → $expected', ({ value, expected }) => {
    expect(toMoneyString(value)).toBe(expected);
  });

  it('never produces floating-point artifacts', () => {
    const artifact = toMoneyString('0.1').length; // smoke: fixed format
    expect(artifact).toBe(4); // "0.10"
    expect(toMoneyString(toDecimal('0.2').plus(toDecimal('0.1')))).toBe('0.30');
  });
});

describe('toDecimal (strict money parsing)', () => {
  it.each(['0.1', '0.20', '123', '123.45', '-12.50', '999999999.99'])(
    'accepts strict money string %s',
    (value) => {
      expect(toDecimal(value).toString()).toBe(new Prisma.Decimal(value).toString());
    },
  );

  it.each([
    '12.345', // over-scale → would be silently rounded by the DB
    '0.30000000000000004',
    '1e3',
    '1,000.00',
    ' 100.00',
    '100.00 ',
    '',
    'abc',
    '١٢٣', // arabic-indic digits are rejected (DR-16: latn digits only)
    '+5.00',
  ])('rejects malformed money string %s', (value) => {
    expect(() => toDecimal(value)).toThrow(MoneyParseError);
  });

  it('rejects non-string non-Decimal inputs (numbers must never enter money paths)', () => {
    expect(() => toDecimal(0.3 as unknown as string)).toThrow(MoneyParseError);
  });
});

describe('idToString (DR-11 BigInt serialization)', () => {
  it.each([
    { id: 1n, expected: '1' },
    { id: 42n, expected: '42' },
    { id: 9007199254740993n, expected: '9007199254740993' }, // beyond Number.MAX_SAFE_INTEGER — string-exact
  ])('$id → "$expected"', ({ id, expected }) => {
    expect(idToString(id)).toBe(expected);
  });
});
