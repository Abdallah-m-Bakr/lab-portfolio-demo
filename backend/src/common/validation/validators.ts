/**
 * DTO validation helpers (Phase 03 — TASK §4.3: strict class-validator with
 * explicit type/length/format limits; the §1.4 error envelope carries stable
 * machine keys only, localized by the frontend — DECISIONS DR-13).
 */

import {
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
  ValidationOptions,
  registerDecorator,
} from 'class-validator';
import { parseInstantStrict } from '../datetime';

/**
 * Decorator options carrying a STABLE machine key as the constraint message
 * (`MONEY_MALFORMED`, `INVALID_INSTANT`, …). The exception factory treats any
 * all-caps message as a stable envelope key; plain constraint messages map to
 * per-field buckets (see validation-exception-factory.ts).
 */
export function stableMessage(key: string): ValidationOptions {
  return { message: key };
}

/** Money values are exact strings with at most 2 fraction digits (SRS §1.4, DR-14). */
const MONEY_PATTERN = /^-?\d+(\.\d{1,2})?$/;

export function isMoneyString(value: unknown): boolean {
  return typeof value === 'string' && MONEY_PATTERN.test(value);
}

@ValidatorConstraint({ name: 'isMoneyString' })
class MoneyStringConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return isMoneyString(value);
  }

  defaultMessage(_args: ValidationArguments): string {
    return 'MONEY_MALFORMED';
  }
}

/** Money DTO field: must be a string of the exact money form `[-]digits(.dd)?`. */
export function IsMoneyString(validationOptions?: ValidationOptions): PropertyDecorator {
  return function (object: object, propertyName: string | symbol): void {
    registerDecorator({
      name: 'isMoneyString',
      target: object.constructor,
      propertyName: String(propertyName),
      options: validationOptions,
      constraints: [],
      validator: MoneyStringConstraint,
    });
  };
}

/** Absolute ISO-8601 instant with timezone (SRS §1.4 — bare dates are NOT instants). */
export function isValidInstant(value: unknown): boolean {
  return typeof value === 'string' && parseInstantStrict(value) !== null;
}

@ValidatorConstraint({ name: 'isInstant' })
class InstantConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return isValidInstant(value);
  }

  defaultMessage(_args: ValidationArguments): string {
    return 'INVALID_INSTANT';
  }
}

/** Timestamp DTO field: must be an absolute ISO-8601 instant (Z or ±HH:MM). */
export function IsInstantString(validationOptions?: ValidationOptions): PropertyDecorator {
  return function (object: object, propertyName: string | symbol): void {
    registerDecorator({
      name: 'isInstant',
      target: object.constructor,
      propertyName: String(propertyName),
      options: validationOptions,
      constraints: [],
      validator: InstantConstraint,
    });
  };
}

/** Digit-only strings (URL/BigInt ids, `page`/`pageSize` query values). */
const DIGITS_PATTERN = /^\d+$/;

@ValidatorConstraint({ name: 'isNumericString' })
class NumericStringConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return typeof value === 'string' && DIGITS_PATTERN.test(value) && value.length <= 18;
  }

  defaultMessage(_args: ValidationArguments): string {
    return 'INVALID_FORMAT';
  }
}

export function IsNumericString(validationOptions?: ValidationOptions): PropertyDecorator {
  return function (object: object, propertyName: string | symbol): void {
    registerDecorator({
      name: 'isNumericString',
      target: object.constructor,
      propertyName: String(propertyName),
      options: validationOptions,
      constraints: [],
      validator: NumericStringConstraint,
    });
  };
}

/**
 * PATCH-visit age UNION: the legacy years-only digit string (0..150) OR the
 * create-page components object `{ years?, months?, days? }` (each present
 * part a non-negative int within its bound — years 0..150, months 0..11,
 * days 0..30; absent parts are ZERO per the operator brief; the one-positive
 * domain rule stays in the service). Mirrors the two create/edit shapes so
 * the edit page can carry the exact same contract as the create page.
 */
export function isValidPatientAgeShape(value: unknown): boolean {
  if (typeof value === 'string') {
    return /^\d{1,3}$/.test(value) && Number(value) <= 150;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (key !== 'years' && key !== 'months' && key !== 'days') {
      return false;
    }
    const part = record[key];
    if (typeof part !== 'number' || !Number.isInteger(part) || part < 0) {
      return false;
    }
    const max = key === 'years' ? 150 : key === 'months' ? 11 : 30;
    if (part > max) {
      return false;
    }
  }
  return true;
}

@ValidatorConstraint({ name: 'isPatientAgeShape' })
class PatientAgeShapeConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return isValidPatientAgeShape(value);
  }

  defaultMessage(_args: ValidationArguments): string {
    return 'PATIENT_AGE_INVALID';
  }
}

export function IsPatientAgeShape(validationOptions?: ValidationOptions): PropertyDecorator {
  return function (object: object, propertyName: string | symbol): void {
    registerDecorator({
      name: 'isPatientAgeShape',
      target: object.constructor,
      propertyName: String(propertyName),
      options: validationOptions,
      constraints: [],
      validator: PatientAgeShapeConstraint,
    });
  };
}
