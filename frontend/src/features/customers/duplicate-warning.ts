import type { CustomerWarning } from '../../api/customers';

/**
 * FR-CUST-005 duplicate-phone advisory on the client (DR-03): the server
 * returns `warnings` beside a successful create/edit; the UI renders them as
 * a status (never an error, never a rejection). `duplicateTemplate` carries an
 * `{{names}}` slot filled with the existing customers' names joined by the
 * locale separator; unknown advisory codes fall back to `otherTemplate`
 * showing the stable server key (ops-facing, no fabricated meaning).
 */
export function formatCustomerWarnings(
  warnings: CustomerWarning[],
  duplicateTemplate: string,
  otherTemplate: string,
  namesSeparator: string,
): string[] {
  return warnings.map((warning) => {
    if (warning.code === 'DUPLICATE_PHONE') {
      const names = (warning.existingCustomers ?? []).map((row) => row.name).join(namesSeparator);
      return duplicateTemplate.replace('{{names}}', names);
    }
    return otherTemplate.replace('{{keys}}', warning.messageKey);
  });
}
