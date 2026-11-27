import {
  ValidatorConstraint,
  ValidatorConstraintInterface,
  ValidationArguments,
  registerDecorator,
} from 'class-validator';

/**
 * Shared semantic field rules (QA6 input-validation campaign, DR-71):
 *
 * **Egyptian mobile phone** — the operator-mandated rule. Loose separators and
 * the international forms are ACCEPTED and understood, but the number itself
 * must be a valid Egyptian mobile:
 *  - local:      01[0,1,2,5] + 8 digits  (11 digits total)
 *  - accepted input shapes: `01012345678`, `0101 234 5678`, `0101-234-5678`,
 *    `(010) 1234 5678`, `+20 101 234 5678`, `00201012345678`, `201012345678`
 *    — all normalize to the same local 11-digit number.
 *  - stored value stays AS TYPED (the historical behavior; duplicate-phone
 *    matching semantics unchanged — only VALIDITY is enforced).
 *
 * **Person name** — Arabic or Latin letters required: the trimmed value must
 * contain at least one letter (any language), must not START with a digit,
 * and must not be digits/punctuation only. Spaces and reasonable punctuation
 * (' - . , ( )) stay welcome so real names are never rejected.
 */

/** Characters tolerated AROUND the digits (separators, country-code marks). */
const PHONE_STRIP = /[\s\-().]/g;

/** Normalizes an accepted input shape to the local 11-digit form, or null. */
export function normalizeEgyptianMobile(raw: string): string | null {
  const stripped = raw.replace(PHONE_STRIP, '');
  const match = stripped.match(/^(?:\+?20|0020)?(0?1[0125]\d{8})$/);
  if (match === null || match[1] === undefined) {
    return null;
  }
  const local = match[1];
  return local.startsWith('0') ? local : `0${local}`;
}

export function isEgyptianMobile(raw: unknown): boolean {
  return typeof raw === 'string' && normalizeEgyptianMobile(raw) !== null;
}

/**
 * Person-name content rule: ≥1 letter (Unicode), no leading digit, not a
 * digits/punctuation-only value. Length is enforced separately by @Length.
 */
export function isPersonName(raw: unknown): boolean {
  if (typeof raw !== 'string') {
    return false;
  }
  const value = raw.trim();
  if (value.length === 0) {
    return false;
  }
  if (/^\d/.test(value)) {
    return false; // must not start with a digit
  }
  if (!/\p{L}/u.test(value)) {
    return false; // at least one letter (Arabic, Latin, any language)
  }
  return true;
}

@ValidatorConstraint({ name: 'egyptianMobile' })
export class EgyptianMobileConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return isEgyptianMobile(value);
  }

  defaultMessage(args: ValidationArguments): string {
    return `${args.property}: PHONE_FORMAT`;
  }
}

@ValidatorConstraint({ name: 'personName' })
export class PersonNameConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return isPersonName(value);
  }

  defaultMessage(args: ValidationArguments): string {
    return `${args.property}: NAME_INVALID`;
  }
}

/** Decorator sugar so DTOs read like the rest of the file. */
export function IsEgyptianMobile(messageKey = 'PHONE_FORMAT'): PropertyDecorator {
  return (target, property) => {
    registerDecorator({
      target: target.constructor,
      propertyName: String(property),
      constraints: [],
      options: { message: messageKey },
      validator: EgyptianMobileConstraint,
    });
  };
}

export function IsPersonName(messageKey = 'NAME_INVALID'): PropertyDecorator {
  return (target, property) => {
    registerDecorator({
      target: target.constructor,
      propertyName: String(property),
      constraints: [],
      options: { message: messageKey },
      validator: PersonNameConstraint,
    });
  };
}
