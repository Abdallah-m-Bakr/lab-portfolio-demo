import { Prisma } from '@prisma/client';
import {
  MAX_SINGLE_MONEY,
  checkPaymentBalance,
  isOverpaid,
  outstanding,
  paidSum,
  validateLineItemPrice,
  validatePaymentAmount,
  visitTotal,
} from './financial';
import { toMoneyString } from '../common/decimal';

describe('visitTotal (FR-VISIT-006)', () => {
  it.each([
    { name: 'empty visit totals 0.00', items: [], expected: '0.00' },
    { name: 'single price', items: [{ price: '123.45' }], expected: '123.45' },
    {
      name: 'mixed decimals sum exactly',
      items: [{ price: '1000.00' }, { price: '250.50' }],
      expected: '1250.50',
    },
    {
      name: 'duplicate names still sum both rows (FR-VISIT-003)',
      items: [{ price: '100' }, { price: '120' }],
      expected: '220.00',
    },
    {
      name: 'zero price is legitimate (DR-06)',
      items: [{ price: '0' }, { price: '75.25' }],
      expected: '75.25',
    },
  ])('$name', ({ items, expected }) => {
    expect(visitTotal(items).toFixed(2)).toBe(expected);
  });

  it('is immune to the floating-point "0.1 + 0.2" trap', () => {
    const floatSum = 0.1 + 0.2; // 0.30000000000000004 in IEEE754
    expect(floatSum).not.toBe(0.3); // prove the trap exists in JS numbers
    const decimalSum = visitTotal([{ price: '0.1' }, { price: '0.2' }]);
    expect(decimalSum.toString()).toBe('0.3');
    expect(toMoneyString(decimalSum)).toBe('0.30');
  });

  it('keeps exactness at the SRS maximum single money value', () => {
    const total = visitTotal([{ price: MAX_SINGLE_MONEY.toString() }]);
    expect(total.toFixed(2)).toBe('999999999.99');
  });

  it('never loses precision across many items (BigInt-penny style accumulation)', () => {
    const items = Array.from({ length: 1000 }, () => ({ price: '0.01' }));
    expect(visitTotal(items).toFixed(2)).toBe('10.00');
  });
});

describe('paidSum (FR-PAY-007)', () => {
  it.each([
    { name: 'no payments', payments: [], expected: '0.00' },
    {
      name: 'partial payments accumulate (FR-PAY-002)',
      payments: [{ amount: '300' }, { amount: '200' }],
      expected: '500.00',
    },
    { name: 'exact cents', payments: [{ amount: '0.1' }, { amount: '0.2' }], expected: '0.30' },
  ])('$name', ({ payments, expected }) => {
    expect(paidSum(payments).toFixed(2)).toBe(expected);
  });
});

describe('outstanding + overpay detection (FR-VISIT-006/FR-PAY-008)', () => {
  it.each([
    { name: 'positive outstanding', total: '1000.00', paid: '400.50', expected: '599.50', overpaid: false },
    { name: 'fully paid visit', total: '250.00', paid: '250.00', expected: '0.00', overpaid: false },
    { name: 'zero-payment visit', total: '250.00', paid: '0.00', expected: '250.00', overpaid: false },
    {
      name: 'overpaid state is exact and detectable',
      total: '100.00',
      paid: '200.00',
      expected: '-100.00',
      overpaid: true,
    },
  ])('$name', ({ total, paid, expected, overpaid }) => {
    const result = outstanding(total, paid);
    expect(result.toFixed(2)).toBe(expected);
    expect(isOverpaid(total, paid)).toBe(overpaid);
  });
});

describe('checkPaymentBalance (FR-PAY-008/009, DR-05)', () => {
  it.each([
    {
      name: 'create within balance is allowed and reports remaining balance',
      visitTotal: '1000.00',
      paidExcluding: '300.00',
      amount: '400.00',
      expectedMax: '700.00',
    },
    {
      name: 'exactly reaching the balance is allowed (boundary)',
      visitTotal: '1000.00',
      paidExcluding: '300.00',
      amount: '700.00',
      expectedMax: '700.00',
    },
    {
      name: 'exceeding by one cent is rejected with the exact max',
      visitTotal: '1000.00',
      paidExcluding: '300.00',
      amount: '700.01',
      expectedMax: '700.00',
      violation: 'PAYMENT_EXCEEDS_BALANCE',
    },
    {
      name: 'zero amount rejected (no clamping)',
      visitTotal: '1000.00',
      paidExcluding: '0.00',
      amount: '0.00',
      expectedMax: '1000.00',
      violation: 'PAYMENT_AMOUNT_NOT_POSITIVE',
    },
    {
      name: 'negative amount rejected',
      visitTotal: '1000.00',
      paidExcluding: '0.00',
      amount: '-1.00',
      expectedMax: '1000.00',
      violation: 'PAYMENT_AMOUNT_NOT_POSITIVE',
    },
    {
      name: 'already-exhausted balance clamps the reported max to zero and rejects',
      visitTotal: '100.00',
      paidExcluding: '100.00',
      amount: '0.01',
      expectedMax: '0.00',
      violation: 'PAYMENT_EXCEEDS_BALANCE',
    },
  ])('$name', ({ visitTotal: total, paidExcluding, amount, expectedMax, violation }) => {
    const result = checkPaymentBalance({ visitTotal: total, paidExcluding, amount });
    expect(result.maxAllowed.toFixed(2)).toBe(expectedMax);
    if (violation === undefined) {
      expect(result.ok).toBe(true);
    } else {
      expect(result).toMatchObject({ ok: false, code: violation });
    }
  });

  it('edit path: excluding the edited row recomputes siblings exactly', () => {
    // visit total 500; payments 200 (edited) + 250 (sibling); new amount 100 → 250+100 ≤ 500 ok
    const result = checkPaymentBalance({ visitTotal: '500.00', paidExcluding: '250.00', amount: '100.00' });
    expect(result.ok).toBe(true);
    expect(result.maxAllowed.toFixed(2)).toBe('250.00');
    // editing the 200-row to 260 would violate: 250+260 = 510 > 500
    const rejected = checkPaymentBalance({ visitTotal: '500.00', paidExcluding: '250.00', amount: '260.00' });
    expect(rejected).toMatchObject({ ok: false, code: 'PAYMENT_EXCEEDS_BALANCE' });
    expect(rejected.maxAllowed.toFixed(2)).toBe('250.00');
  });

  it('is immune to the 0.1+0.2 floating trap inside the balance rule', () => {
    // total 0.30; sibling 0.10; trying to add 0.20 must be allowed (exact math)
    const allowed = checkPaymentBalance({ visitTotal: '0.30', paidExcluding: '0.10', amount: '0.20' });
    expect(allowed.ok).toBe(true);
  });
});

describe('money bound validators (SRS §1.4 / DR-06)', () => {
  it.each([
    { name: 'zero price allowed (complimentary)', value: '0.00', violation: null },
    { name: 'regular price', value: '123.45', violation: null },
    { name: 'max single money value', value: '999999999.99', violation: null },
    { name: 'negative price rejected', value: '-0.01', violation: 'MONEY_NEGATIVE' },
    { name: 'negative zero price rejected (strict syntax)', value: '-0.00', violation: 'MONEY_NEGATIVE' },
    { name: 'above SRS max rejected', value: '1000000000.00', violation: 'MONEY_EXCEEDS_MAX' },
    { name: 'three decimals rejected (no silent rounding)', value: '12.345', violation: 'MONEY_MALFORMED' },
    { name: 'float artifact rejected', value: '0.30000000000000004', violation: 'MONEY_MALFORMED' },
    { name: 'garbage rejected', value: 'not-money', violation: 'MONEY_MALFORMED' },
  ])('line item: $name', ({ value, violation }) => {
    expect(validateLineItemPrice(value)).toBe(violation === null ? null : violation);
  });

  it.each([
    { name: 'positive amount', value: '50.00', violation: null },
    { name: 'zero amount rejected for payments', value: '0.00', violation: 'MONEY_NOT_POSITIVE' },
    { name: 'negative amount rejected', value: '-5.00', violation: 'MONEY_NOT_POSITIVE' },
    { name: 'garbage rejected', value: 'not-money', violation: 'MONEY_MALFORMED' },
    { name: 'comma-grouped rejected', value: '1,000.00', violation: 'MONEY_MALFORMED' },
    { name: 'exponent notation rejected', value: '1e3', violation: 'MONEY_MALFORMED' },
    { name: 'empty string rejected', value: '', violation: 'MONEY_MALFORMED' },
    { name: 'three decimals rejected (no silent rounding)', value: '12.345', violation: 'MONEY_MALFORMED' },
  ])('payment: $name', ({ value, violation }) => {
    expect(validatePaymentAmount(value)).toBe(violation === null ? null : violation);
  });

  it('over-scale and artifact strings are malformed (never silently rounded)', () => {
    expect(validateLineItemPrice('0.30000000000000004')).toBe('MONEY_MALFORMED');
    expect(validatePaymentAmount('12.345')).toBe('MONEY_MALFORMED');
  });

  it('Decimal instances validate exactly like strings', () => {
    expect(validateLineItemPrice(new Prisma.Decimal('10.00'))).toBeNull();
    expect(validatePaymentAmount(new Prisma.Decimal('0'))).toBe('MONEY_NOT_POSITIVE');
  });
});
