import { ValidationError } from 'class-validator';
import { PagedQueryDto } from './paged-query.dto';
import { validationExceptionFactory } from './validation-exception-factory';

/**
 * Unit checks for the §1.4 validation envelope factory:
 * body → 400, query → 422; per-field stable message keys; full property paths
 * for nested/unknown violations (SRS §1.4 / DR-13 / FR-SEARCH-005+006).
 */

function leafError(property: string, constraints: Record<string, string>, target?: object): ValidationError {
  const error = new ValidationError();
  error.property = property;
  error.constraints = constraints;
  error.children = [];
  if (target !== undefined) {
    error.target = target;
  }
  return error;
}

describe('validationExceptionFactory', () => {
  it('body violations produce a 400 envelope with per-field stable keys', () => {
    const httpException = validationExceptionFactory([
      leafError('name', { isNotEmpty: 'name should not be empty' }),
    ]);
    const payload = httpException.getResponse() as {
      statusCode: number;
      code: string;
      messageKey: string;
      errors: Array<{ field: string; code: string; messageKey: string }>;
    };
    expect(payload.statusCode).toBe(400);
    expect(payload.code).toBe('VALIDATION_ERROR');
    expect(payload.errors).toEqual([{ field: 'name', code: 'REQUIRED', messageKey: 'NAME_REQUIRED' }]);
  });

  it('a decorator-supplied ALL-CAPS message passes through as the stable messageKey', () => {
    const httpException = validationExceptionFactory([
      leafError('price', { isMoneyString: 'MONEY_MALFORMED' }),
    ]);
    const payload = httpException.getResponse() as {
      errors: Array<{ field: string; messageKey: string }>;
    };
    expect(payload.errors).toEqual([
      { field: 'price', code: 'INVALID_VALUE', messageKey: 'MONEY_MALFORMED' },
    ]);
  });

  it('constraint-bucket keys reach the message even WITHOUT a custom message', () => {
    const httpException = validationExceptionFactory([leafError('email', { matches: 'email must match' })]);
    const payload = httpException.getResponse() as {
      errors: Array<{ field: string; code: string; messageKey: string }>;
    };
    const first = payload.errors[0];
    if (first === undefined) {
      throw new Error('factory produced no error items');
    }
    expect(first.code).toBe('INVALID_FORMAT');
    expect(first.messageKey).toBe('EMAIL_INVALID_FORMAT');
  });

  it('query DTO targets produce a 422 envelope (FR-SEARCH-005)', () => {
    const queryDto = new PagedQueryDto();
    const httpException = validationExceptionFactory([
      leafError('pageSize', { isNumericString: 'INVALID_FORMAT' }, queryDto),
    ]);
    const payload = httpException.getResponse() as { statusCode: number; errors: unknown[] };
    expect(payload.statusCode).toBe(422);
    expect(payload.errors).toEqual([
      { field: 'pageSize', code: 'INVALID_VALUE', messageKey: 'INVALID_FORMAT' },
    ]);
  });

  it('unknown fields surface as UNKNOWN_FIELD items on their full path', () => {
    const rootError = leafError('name', { isString: 'name must be a string' });
    rootError.children = [leafError('hacker', { whitelistValidation: 'hacker should not exist' })];
    const httpException = validationExceptionFactory([rootError]);
    const payload = httpException.getResponse() as {
      errors: Array<{ field: string; code: string; messageKey: string }>;
    };
    expect(payload.errors).toEqual(
      expect.arrayContaining([{ field: 'name.hacker', code: 'UNKNOWN_FIELD', messageKey: 'UNKNOWN_FIELD' }]),
    );
  });

  it('nested array paths keep their indices in the report', () => {
    const item = leafError('price', { isMoneyString: 'MONEY_MALFORMED' });
    const zeroChild = new ValidationError();
    zeroChild.property = '0';
    zeroChild.children = [item];
    const rootError = new ValidationError();
    rootError.property = 'lineItems';
    rootError.children = [zeroChild];
    const payload = (
      validationExceptionFactory([rootError]).getResponse() as {
        errors: Array<{ field: string; code: string; messageKey: string }>;
      }
    ).errors;
    expect(payload).toEqual([
      { field: 'lineItems.0.price', code: 'INVALID_VALUE', messageKey: 'MONEY_MALFORMED' },
    ]);
  });

  const keyOf = (payload: { errors: Array<{ messageKey: string }> }): string | undefined =>
    payload.errors[0]?.messageKey;

  it('REQUIRED outranks length/format even when class-validator enumerates length first', () => {
    // Registration order in real DTOs: Length bottom-decorator runs before
    // IsNotEmpty; the factory must still report the missing value, not the
    // secondary length failure.
    for (const constraints of [
      { length: 'NAME_LENGTH', isNotEmpty: 'NAME_REQUIRED' },
      { isNotEmpty: 'NAME_REQUIRED', length: 'NAME_LENGTH' },
    ]) {
      const httpException = validationExceptionFactory([leafError('name', constraints)]);
      const payload = httpException.getResponse() as { errors: Array<{ messageKey: string }> };
      expect(keyOf(payload)).toBe('NAME_REQUIRED');
    }
  });

  it('INVALID_TYPE outranks length for a wrong-typed value', () => {
    const httpException = validationExceptionFactory([
      leafError('name', { isString: 'NAME_INVALID_TYPE', length: 'NAME_LENGTH' }),
    ]);
    const payload = httpException.getResponse() as { errors: Array<{ messageKey: string }> };
    expect(keyOf(payload)).toBe('NAME_INVALID_TYPE');
  });

  it('INVALID_FORMAT outranks a custom INVALID_VALUE message', () => {
    const httpException = validationExceptionFactory([
      leafError('code', { isMoneyString: 'MONEY_MALFORMED', matches: 'CODE_INVALID_FORMAT' }),
    ]);
    const payload = httpException.getResponse() as { errors: Array<{ messageKey: string }> };
    expect(keyOf(payload)).toBe('CODE_INVALID_FORMAT');
  });
});
