/**
 * Typed domain-rule violations (Phase 02 groundwork for the Phase 03 error
 * mapping — SRS §1.4 envelope: stable `code` + `messageKey`; DECISIONS DR-13
 * "errors are code-first and localized by the frontend").
 *
 * Domain helpers throw this single typed error carrying a stable machine code
 * so the HTTP layer can map it without parsing messages. Human-readable text
 * stays out of the domain layer (localization is frontend-side, FR-UI-002).
 */
export class DomainRuleError extends Error {
  constructor(
    /** Stable machine identifier, e.g. PAYMENT_EXCEEDS_BALANCE (SRS §1.4). */
    readonly code: string,
    /** Optional stable details (e.g. maxAllowed as an exact money string). */
    readonly details?: Readonly<Record<string, string>>,
  ) {
    super(code);
    this.name = 'DomainRuleError';
  }
}
