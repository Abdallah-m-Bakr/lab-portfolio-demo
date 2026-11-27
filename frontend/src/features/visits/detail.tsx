import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Button,
  ConfirmDialog,
  ErrorState,
  FieldGroup,
  Input,
  Spinner,
  Table,
  TotalsBand,
  useDialogEscape,
  type TableColumn,
} from '../../components';
import {
  /* ---- settlements UI retired to a code comment (2026-10-28) ----
   * The settlements (تسوية مُعتمد) section/dialogs are intentionally not
   * rendered; their code stays below, commented, for a later re-enable.
   * The totals accounting (paid/settled/outstanding on `visit.totals`)
   * is UNTOUCHED. These unused-until-then imports ride the same comment:
  createAdjustment,
  deleteAdjustment,
  type VisitAdjustmentRecord,
  ---- end retired settlements imports ---- */
  deleteVisit,
  getVisit,
  updateVisit,
  type VisitAggregateRecord,
} from '../../api/visits';
import { ApiError } from '../../api/client';
import { describeApiError } from '../../api/errorMapping';
import {
  confirmPaymentDelete,
  createPayment,
  editPayment,
  type PaymentSubmitInput,
} from '../payments/actions';
import { PaymentDialog, moneyToScaledInt } from '../payments';
import { formatDateTime, formatMoney } from '../../i18n/formatters';
import { useLanguage } from '../../components/TotalsBand';
import type { Language } from '../../i18n';
import { LineItemsEditor, type EditorRow } from './line-items-editor';
import { formatCustomerWarnings } from '../customers/duplicate-warning';
import {
  validateAgeComponent,
  validateEgyptianPhone,
  validateMoneyAmount,
  validatePersonName,
} from '../../lib/validation';
import './visits.css';

/**
 * Visit record screen (wave FR-UX-005/FR-UX-009 + Phase 06 payments + DR-51/
 * DR-52 + completion DR-69): the totals band is STATE-DRIVEN (visitTotal
 * source/state chip, settled slot, amber unresolved note — never a silently
 * zero); ONE expanded edit dialog carries every editable surface in collapsible
 * sections — the SHARED patient record (name/phone, behind an explicit confirm:
 * the correction reflects on ALL visits of the same record), the visit-specific
 * fields (doctor, age — never the system-owned visit instant, DR-67), the
 * line-items replacement set, and the approved manual total — saved as ONE
 * PATCH (visit + customer atomic; a duplicate phone returns a WARNING, never a
 * rejection). The settlements ledger lived in its own section (never listed
 * under payments, DR-52) — RETIRED from the UI on 2026-10-28 per the operator
 * note: its section/dialogs/handlers are kept verbatim as code comments below
 * (nothing in the visit/paid/outstanding math changed), and payments keep
 * their record/edit/delete flows.
 * Server field errors map to inputs; 409 VISIT_OVERPAID stays localized with
 * the server amounts (occupied = paid + settled).
 *
 * Create/Edit parity (2026-10-27): the visit-fields section carries the SAME
 * fields as the new-visit page — the REQUIRED treating doctor, the THREE-part
 * patient age (years/months/days with the exact create-page rules), and the
 * REQUIRED two-option gender radio pair — loaded from the stored visit and
 * sent under the create-page contract ({ years, months, days } + gender).
 * Legacy visits without some values load them empty and need the operator to
 * fill the required fields before a save (no silent defaulting), and a
 * legacy years-only age loads its sub-units empty without ever inventing
 * values. */

interface EditDialogDraft {
  customerName: string;
  customerPhone: string;
  doctorName: string;
  ageYears: string;
  ageMonths: string;
  ageDays: string;
  gender: '' | 'male' | 'female';
  manualTotal: string;
  rows: EditorRow[];
}

export function VisitDetailPage(): React.JSX.Element {
  const { t } = useTranslation();
  const params = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const language: Language = useLanguage();
  const visitId = params.id ?? '';

  const [rowItemErrors, setRowItemErrors] = useState<Record<number, { name?: string; price?: string }>>({});

  // ---- ONE expanded edit dialog (completion DR-69): shared patient + visit
  // fields + line items + approved total, saved as ONE atomic PATCH ----
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editDraft, setEditDraft] = useState<EditDialogDraft>({
    customerName: '',
    customerPhone: '',
    doctorName: '',
    ageYears: '',
    ageMonths: '',
    ageDays: '',
    gender: '',
    manualTotal: '',
    rows: [],
  });
  const [editDialogError, setEditDialogError] = useState<string | undefined>(undefined);
  const [editFieldErrors, setEditFieldErrors] = useState<Record<string, string>>({});
  const [editSaving, setEditSaving] = useState(false);
  /** A customer-affecting save waits behind an explicit confirm (DR-69). */
  const [pendingCustomerEdit, setPendingCustomerEdit] = useState<Record<string, unknown> | undefined>(
    undefined,
  );
  /** Duplicate-phone (or other) warnings returned beside a successful save. */
  const [editWarnings, setEditWarnings] = useState<string[]>([]);
  // ---- live validation lines (QA6 DR-71 + create/edit parity) ----
  const [liveCustomerName, setLiveCustomerName] = useState<string | undefined>(undefined);
  const [liveCustomerPhone, setLiveCustomerPhone] = useState<string | undefined>(undefined);
  /** Per-component age lines + the group-level rule error (all-zero / server
   * side) — the same shape the new-visit page uses. */
  const [ageComponentLive, setAgeComponentLive] = useState<
    Record<'years' | 'months' | 'days', string | undefined>
  >({ years: undefined, months: undefined, days: undefined });
  const [ageError, setAgeError] = useState<string | undefined>(undefined);
  const [doctorError, setDoctorError] = useState<string | undefined>(undefined);
  const [genderError, setGenderError] = useState<string | undefined>(undefined);
  const [liveManualTotal, setLiveManualTotal] = useState<string | undefined>(undefined);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteInFlight, setDeleteInFlight] = useState(false);
  const [pageError, setPageError] = useState<string | undefined>(undefined);

  // ---- settlements ledger state (wave DR-52) ----
  // RETIRED to a code comment (2026-10-28): the settlements section and its
  // dialogs are no longer rendered; the original state hooks stay here,
  // commented, so the code can be restored verbatim later.
  /*
  const [addAdjustmentOpen, setAddAdjustmentOpen] = useState(false);
  const [adjustmentDraft, setAdjustmentDraft] = useState({ amount: '', note: '' });
  const [adjustmentError, setAdjustmentError] = useState<string | undefined>(undefined);
  const [adjustmentSaving, setAdjustmentSaving] = useState(false);
  const [deleteAdjustmentTarget, setDeleteAdjustmentTarget] = useState<VisitAdjustmentRecord | undefined>(
    undefined,
  );
  */

  // ---- Phase 06: payment dialogs (FR-PAY-001/005/006) ----
  const [addPaymentOpen, setAddPaymentOpen] = useState(false);
  const [editPaymentTarget, setEditPaymentTarget] = useState<
    VisitAggregateRecord['payments'][number] | undefined
  >(undefined);
  const [deletePaymentTarget, setDeletePaymentTarget] = useState<
    VisitAggregateRecord['payments'][number] | undefined
  >(undefined);
  const [paymentActionBusy, setPaymentActionBusy] = useState(false);
  const [pagePaymentError, setPagePaymentError] = useState<string | undefined>(undefined);

  useDialogEscape({
    open: editDialogOpen,
    onCancel: () => setEditDialogOpen(false),
    guarded: editSaving,
  });
  // RETIRED with the settlements section (2026-10-28): the escape hook for
  // its dialog rides the same comment block.
  /*
  useDialogEscape({
    open: addAdjustmentOpen,
    onCancel: () => setAddAdjustmentOpen(false),
    guarded: adjustmentSaving,
  });
  */

  const visitQuery = useQuery({
    queryKey: ['visit-detail', visitId],
    queryFn: () => getVisit(visitId),
    enabled: visitId !== '',
  });

  const visit: VisitAggregateRecord | undefined = visitQuery.data?.data;

  if (visitId === '') {
    return (
      <ErrorState
        title={t('api.VISIT_NOT_FOUND')}
        description={t('errors.loadFailedDesc')}
        actionLabel={t('visitsScreen.detail.back')}
        onAction={() => navigate('/visits')}
      />
    );
  }

  const invalidate = (): void => {
    void queryClient.invalidateQueries({ queryKey: ['visit-detail', visitId] });
    void queryClient.invalidateQueries({ queryKey: ['visits-list'] });
    void queryClient.invalidateQueries({ queryKey: ['visits', 'recent'] });
    void queryClient.invalidateQueries({ queryKey: ['customer-visits'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    void queryClient.invalidateQueries({ queryKey: ['reports'] });
  };

  /** Normalizes the editor rows into the wire payload (prices optional). */
  const normalizeRows = (rows: EditorRow[]): Array<{ name: string; price?: string }> =>
    rows
      .filter((row) => row.name !== '' || row.price !== '')
      .map((row) => (row.price === '' ? { name: row.name } : { name: row.name, price: row.price }));

  const rowsDiffer = (a: EditorRow[], b: Array<{ name: string; price: string | null }>): boolean => {
    const left = a.filter((row) => row.name !== '' || row.price !== '');
    if (left.length !== b.length) {
      return true;
    }
    return left.some((row, index) => {
      const other = b[index];
      if (other === undefined) {
        return true;
      }
      return row.name !== other.name || row.price !== (other.price ?? '');
    });
  };

  // ---- live rule runners: typing = immediate-only; blur = strict ----
  const runEditNameRule = (value: string, _strict: boolean) => {
    const key = validatePersonName(value, true);
    setLiveCustomerName(key === undefined ? undefined : t(key));
  };
  const runEditPhoneRule = (value: string, strict: boolean) => {
    const key = validateEgyptianPhone(value, strict);
    setLiveCustomerPhone(key === undefined ? undefined : t(key));
  };
  /** Age COMPONENT runner — the EXACT new-visit page rule (years 0..150,
   * months 0..11, days 0..30; empty input stays valid since an omitted part
   * is zero; the all-parts rule lives in the submit gate). */
  const runEditAgeComponentRule = (
    part: 'years' | 'months' | 'days',
    value: string,
    strict: boolean,
  ): string | undefined => {
    const max = part === 'years' ? 150 : part === 'months' ? 11 : 30;
    const key = validateAgeComponent(value, { max, strict });
    const message = key === undefined ? undefined : t(key);
    setAgeComponentLive((previous) => ({ ...previous, [part]: message }));
    return message;
  };
  const runEditManualRule = (value: string, strict: boolean) => {
    const key = validateMoneyAmount(value, { strict });
    setLiveManualTotal(key === undefined ? undefined : t(key));
  };

  const openEditDialog = (): void => {
    if (visit === undefined) {
      return;
    }
    // Every stored value loads; a LEGACY row without a sub-unit (or without
    // the gender) loads EMPTY — the operator fills the required fields, and
    // nothing is invented or defaulted.
    setEditDraft({
      customerName: visit.customer.name,
      customerPhone: visit.customer.phone,
      doctorName: visit.doctorName ?? '',
      ageYears: visit.patientAge === null ? '' : String(visit.patientAge),
      ageMonths: visit.patientAgeMonths === null ? '' : String(visit.patientAgeMonths),
      ageDays: visit.patientAgeDays === null ? '' : String(visit.patientAgeDays),
      gender: visit.gender ?? '',
      manualTotal: visit.totals.totalSource === 'manual' ? visit.totals.visitTotal : '',
      rows: visit.lineItems.map((item) => ({ name: item.name, price: item.price ?? '' })),
    });
    setEditFieldErrors({});
    setRowItemErrors({});
    setAgeComponentLive({ years: undefined, months: undefined, days: undefined });
    setAgeError(undefined);
    setDoctorError(undefined);
    setGenderError(undefined);
    setLiveManualTotal(undefined);
    setEditDialogError(undefined);
    setEditDialogOpen(true);
  };

  const saveEdit = async (payload: Record<string, unknown>): Promise<void> => {
    if (visit === undefined || editSaving) {
      return;
    }
    setEditSaving(true);
    setEditDialogError(undefined);
    setEditFieldErrors({});
    setRowItemErrors({});
    try {
      const envelope = await updateVisit(visit.id, payload);
      setEditDialogOpen(false);
      setPendingCustomerEdit(undefined);
      // DR-03: a shared corrected phone comes back as a WARNING (never a
      // rejection) — surfaced as a status note on the record, not an error.
      setEditWarnings(
        formatCustomerWarnings(
          envelope.warnings ?? [],
          t('customersScreen.warnings.duplicatePhone'),
          t('customersScreen.warnings.other'),
          language === 'en' ? ', ' : '، ',
        ),
      );
      invalidate();
    } catch (error) {
      const localized = describeApiError(error);
      if (error instanceof ApiError) {
        const next: Record<string, string> = {};
        const nextRows: Record<number, { name?: string; price?: string }> = {};
        for (const item of error.fieldErrors ?? []) {
          const nested = /^lineItems\.(\d+)\.(name|price)$/.exec(item.field);
          if (nested !== null) {
            const index = Number(nested[1]);
            const field = (nested[2] === 'name' ? 'name' : 'price') as 'name' | 'price';
            const message =
              localized.fieldErrors.find((view) => view.field === item.field)?.message ?? localized.message;
            nextRows[index] = { ...nextRows[index], [field]: message };
          } else if (item.field === 'patientAge' || item.field.startsWith('patientAge.')) {
            // Age rules surface on the age group (same as the new-visit page).
            if (ageError === undefined) {
              setAgeError(localized.message);
            }
          } else if (item.field === 'doctorName') {
            setDoctorError(localized.message);
          } else if (item.field === 'gender') {
            setGenderError(localized.message);
          } else if (next[item.field] === undefined) {
            const view = localized.fieldErrors.find((entry) => entry.field === item.field);
            next[item.field] = view?.message ?? localized.message;
          }
        }
        setRowItemErrors(nextRows);
        setEditFieldErrors(next);
      }
      setEditDialogError(localized.message); // 409 VISIT_OVERPAID lands here
    } finally {
      setEditSaving(false);
    }
  };

  /**
   * Builds the ONE PATCH payload from the expanded draft: every section
   * contributes its diff only — the shared patient block rides the same
   * transaction; line items are the full replacement set; the visit instant
   * is NEVER in the payload (DR-67). A customer-affecting diff first waits
   * behind an explicit confirm.
   *
   * The visit fields follow the CREATE-page rules exactly (2026-10-27
   * parity): the doctor is REQUIRED, the gender is REQUIRED, and the age is
   * the required three-part components set — sent as the create-page
   * `{ years, months, days }` contract; the loaded stored values keep their
   * parts (an untouched field never resets another part).
   */
  const submitEdit = (): void => {
    if (visit === undefined || editSaving) {
      return;
    }
    // Strict live gates BEFORE building the payload (server re-enforces all).
    const nameKey = validatePersonName(editDraft.customerName, true);
    const phoneKey = validateEgyptianPhone(editDraft.customerPhone, true);
    const manualKey = validateMoneyAmount(editDraft.manualTotal, { strict: true });
    if (nameKey !== undefined || phoneKey !== undefined || manualKey !== undefined) {
      setEditFieldErrors({
        ...(nameKey !== undefined ? { 'customer.name': t(nameKey) } : {}),
        ...(phoneKey !== undefined ? { 'customer.phone': t(phoneKey) } : {}),
        ...(manualKey !== undefined ? { manualTotal: t(manualKey) } : {}),
      });
      setLiveCustomerName(nameKey === undefined ? undefined : t(nameKey));
      setLiveCustomerPhone(phoneKey === undefined ? undefined : t(phoneKey));
      setLiveManualTotal(manualKey === undefined ? undefined : t(manualKey));
      return;
    }

    // -- required visit fields, EXACTLY the create-page rules --
    // Doctor: mandatory (create-rule parity; DOCTOR_NAME_REQUIRED).
    if (editDraft.doctorName.trim() === '') {
      setDoctorError(t('api.DOCTOR_NAME_REQUIRED'));
      return;
    }
    // Gender: mandatory selection — never an invented default (a legacy visit
    // without one loads unselected).
    if (editDraft.gender === '') {
      setGenderError(t('visitsScreen.new.genderRequired'));
      return;
    }
    // Age: three components, strict per-part rules + the same all-zero rule
    // the create page applies (at least one positive component).
    setAgeError(undefined);
    let ageInvalid = false;
    for (const entry of [
      { part: 'years' as const, value: editDraft.ageYears },
      { part: 'months' as const, value: editDraft.ageMonths },
      { part: 'days' as const, value: editDraft.ageDays },
    ]) {
      if (runEditAgeComponentRule(entry.part, entry.value, true) !== undefined) {
        ageInvalid = true;
      }
    }
    const ageAllEmpty =
      editDraft.ageYears.trim() === '' &&
      editDraft.ageMonths.trim() === '' &&
      editDraft.ageDays.trim() === '';
    const ageAllExplicitZero =
      ['0', '00', '000'].includes(editDraft.ageYears.trim()) &&
      ['0', '00'].includes(editDraft.ageMonths.trim()) &&
      ['0', '00'].includes(editDraft.ageDays.trim());
    if (!ageInvalid && (ageAllEmpty || ageAllExplicitZero)) {
      setAgeError(t('visitsScreen.new.ageAllZero'));
      ageInvalid = true;
    }
    if (ageInvalid) {
      return;
    }

    const payload: Record<string, unknown> = {};

    // -- shared patient record (reflected on ALL visits of the record) --
    const nameTrim = editDraft.customerName.trim();
    const phoneTrim = editDraft.customerPhone.trim();
    const customerChanged = nameTrim !== visit.customer.name || phoneTrim !== visit.customer.phone;
    if (customerChanged) {
      payload.customer = {
        ...(nameTrim !== visit.customer.name ? { name: nameTrim } : {}),
        ...(phoneTrim !== visit.customer.phone ? { phone: phoneTrim } : {}),
      };
    }

    // -- visit-specific fields (THIS visit only) --
    const doctorTrim = editDraft.doctorName.trim();
    const manualTrim = editDraft.manualTotal.trim();
    // Create-rule parity: the doctor is required in the dialog, so a cleared
    // field never reaches here — the diff never silently nulls it either.
    if (visit.doctorName !== doctorTrim) {
      payload.doctorName = doctorTrim;
    }
    // Age parity: the components object under the create-page contract. Each
    // EMPTY part is 0 (an omitted part is zero), and every part rides the
    // draft — editing one field keeps the two others exactly as loaded (no
    // zeroing of stored values).
    const ageYearsTarget = editDraft.ageYears.trim() === '' ? 0 : Number(editDraft.ageYears.trim());
    const ageMonthsTarget = editDraft.ageMonths.trim() === '' ? 0 : Number(editDraft.ageMonths.trim());
    const ageDaysTarget = editDraft.ageDays.trim() === '' ? 0 : Number(editDraft.ageDays.trim());
    if (
      ageYearsTarget !== (visit.patientAge ?? 0) ||
      ageMonthsTarget !== (visit.patientAgeMonths ?? 0) ||
      ageDaysTarget !== (visit.patientAgeDays ?? 0)
    ) {
      payload.patientAge = { years: ageYearsTarget, months: ageMonthsTarget, days: ageDaysTarget };
    }
    // Gender parity: absent key keeps the stored one; a change sends the
    // selected machine code (never a fallback default — the empty draft on a
    // legacy visit is REQUIRED to be chosen before a save).
    if (visit.gender !== editDraft.gender) {
      payload.gender = editDraft.gender;
    }
    if (visit.totals.totalSource === 'manual' && manualTrim === '') {
      payload.manualTotal = null; // explicit clear → items re-derive server-side
    } else if (manualTrim !== '' && manualTrim !== visit.totals.visitTotal) {
      payload.manualTotal = manualTrim;
    }

    // -- line items: full replacement set when anything differs --
    if (rowsDiffer(editDraft.rows, visit.lineItems)) {
      payload.lineItems = normalizeRows(editDraft.rows);
    }

    if (Object.keys(payload).length === 0) {
      setEditDialogOpen(false); // nothing changed — no needless PATCH
      return;
    }

    if (payload.customer !== undefined && pendingCustomerEdit === undefined) {
      // Shared-record corrections reflect on every visit of this patient —
      // they never apply without the explicit confirm.
      setPendingCustomerEdit(payload);
      return;
    }
    void saveEdit(payload);
  };

  const removeVisit = async (): Promise<void> => {
    if (visit === undefined || deleteInFlight) {
      return;
    }
    setDeleteInFlight(true);
    try {
      await deleteVisit(visit.id);
      invalidate();
      navigate('/visits');
    } catch (error) {
      setPageError(describeApiError(error).message); // e.g. RELATED_RECORDS_EXIST 409
      setDeleteOpen(false);
    } finally {
      setDeleteInFlight(false);
    }
  };

  // RETIRED with the settlements section (2026-10-28): handlers kept, commented,
  // exactly as they were.
  /*
  const createSettlement = async (): Promise<void> => {
    if (visit === undefined || adjustmentSaving) {
      return;
    }
    setAdjustmentSaving(true);
    setAdjustmentError(undefined);
    try {
      await createAdjustment(visit.id, {
        amount: adjustmentDraft.amount.trim(),
        ...(adjustmentDraft.note.trim() === '' ? {} : { note: adjustmentDraft.note.trim() }),
      });
      setAddAdjustmentOpen(false);
      setAdjustmentDraft({ amount: '', note: '' });
      invalidate();
    } catch (error) {
      setAdjustmentError(describeApiError(error).message); // ADJUSTMENT_EXCEEDS_BALANCE too
    } finally {
      setAdjustmentSaving(false);
    }
  };

  const removeSettlement = async (): Promise<void> => {
    if (visit === undefined || deleteAdjustmentTarget === undefined || paymentActionBusy) {
      return;
    }
    setPaymentActionBusy(true);
    try {
      await deleteAdjustment(visit.id, deleteAdjustmentTarget.id);
      setDeleteAdjustmentTarget(undefined);
      invalidate();
    } catch (error) {
      setPagePaymentError(describeApiError(error).message);
      setDeleteAdjustmentTarget(undefined);
    } finally {
      setPaymentActionBusy(false);
    }
  };
  */

  const itemColumns: Array<TableColumn<VisitAggregateRecord['lineItems'][number]>> = [
    { key: 'name', header: t('visitsScreen.detail.item') },
    {
      key: 'price',
      header: t('visitsScreen.detail.price'),
      numeric: true,
      render: (row) =>
        row.price === null ? t('visitsScreen.detail.unpriced') : formatMoney(row.price, language),
    },
  ];

  const paymentColumns: Array<TableColumn<VisitAggregateRecord['payments'][number]>> = [
    {
      key: 'paidAt',
      header: t('visitsScreen.detail.paymentAt'),
      render: (row) => formatDateTime(row.paidAt, language),
    },
    {
      key: 'methodName',
      header: t('visitsScreen.detail.paymentMethod'),
      render: (row) => `${row.methodName} (${row.methodCode})`,
    },
    {
      key: 'amount',
      header: t('visitsScreen.detail.paymentAmount'),
      numeric: true,
      render: (row) => formatMoney(row.amount, language),
    },
    {
      key: 'paymentActions',
      header: t('payments.table.actions'),
      render: (row) => (
        <div className="lms-payment-row__actions">
          <Button
            variant="secondary"
            size="sm"
            aria-label={t('payments.row.edit')}
            onClick={() => {
              setPagePaymentError(undefined);
              setEditPaymentTarget(row);
            }}
          >
            {t('payments.row.edit')}
          </Button>
          <Button
            variant="danger"
            size="sm"
            aria-label={t('payments.row.delete')}
            onClick={() => {
              setPagePaymentError(undefined);
              setDeletePaymentTarget(row);
            }}
          >
            {t('payments.row.delete')}
          </Button>
        </div>
      ),
    },
  ];

  // RETIRED with the settlements section (2026-10-28): columns kept, commented.
  /*
  const adjustmentColumns: Array<TableColumn<VisitAdjustmentRecord>> = [
    {
      key: 'createdAt',
      header: t('visitsScreen.detail.settlementAt'),
      render: (row) => formatDateTime(row.createdAt, language),
    },
    {
      key: 'amount',
      header: t('visitsScreen.detail.settlementAmount'),
      numeric: true,
      render: (row) => formatMoney(row.amount, language),
    },
    { key: 'note', header: t('visitsScreen.detail.settlementNote'), render: (row) => row.note ?? '' },
    {
      key: 'actions',
      header: t('payments.table.actions'),
      render: (row) => (
        <Button
          variant="danger"
          size="sm"
          aria-label={t('payments.row.delete')}
          onClick={() => setDeleteAdjustmentTarget(row)}
        >
          {t('payments.row.delete')}
        </Button>
      ),
    },
  ];
  */

  const outstandingPositive = visit !== undefined && moneyToScaledInt(visit.totals.outstanding) > 0n;
  const totalResolved = visit !== undefined && visit.totals.totalState !== 'partial';
  const canRecordPayment = outstandingPositive && totalResolved;

  return (
    <>
      <div className="lms-customer-detail__head">
        <Link to="/visits" className="lms-customer-detail__back">
          {t('visitsScreen.detail.back')}
        </Link>
      </div>

      {visitQuery.isLoading ? (
        <div role="status" aria-live="polite">
          <Spinner label={t('button.loading')} size="lg" />
        </div>
      ) : visitQuery.isError ? (
        <ErrorState
          title={
            visitQuery.error instanceof ApiError && visitQuery.error.statusCode === 404
              ? t('api.VISIT_NOT_FOUND')
              : t('errors.loadFailedTitle')
          }
          description={describeApiError(visitQuery.error).message}
          retryLabel={t('errors.retry')}
          onRetry={() => void visitQuery.refetch()}
          actionLabel={t('visitsScreen.detail.back')}
          onAction={() => navigate('/visits')}
        />
      ) : visit !== undefined ? (
        <div className="lms-visit-detail">
          <section className="lms-card" aria-label={t('visitsScreen.detail.customer')}>
            <dl className="lms-customer-detail__fields">
              <div>
                <dt className="lms-input__label">{t('visitsScreen.detail.customer')}</dt>
                <dd>
                  <Link to={`/customers/${visit.customer.id}`}>{visit.customer.name}</Link>
                </dd>
              </div>
              <div>
                <dt className="lms-input__label">{t('visitsScreen.detail.visitAtLabel')}</dt>
                <dd>{formatDateTime(visit.visitAt, language)}</dd>
              </div>
              <div>
                <dt className="lms-input__label">{t('visitsScreen.detail.doctorName')}</dt>
                <dd>{visit.doctorName ?? t('visitsScreen.detail.notRecorded')}</dd>
              </div>
              <div>
                <dt className="lms-input__label">{t('visitsScreen.detail.patientAge')}</dt>
                <dd>{visit.patientAge === null ? t('visitsScreen.detail.notRecorded') : visit.patientAge}</dd>
              </div>
              <div>
                <dt className="lms-input__label">{t('visitsScreen.detail.gender')}</dt>
                <dd>
                  {visit.gender === null
                    ? t('visitsScreen.detail.notRecorded')
                    : visit.gender === 'male'
                      ? t('gender.male')
                      : t('gender.female')}
                </dd>
              </div>
              <div>
                <dt className="lms-input__label">{t('visitsScreen.detail.createdAt')}</dt>
                <dd>{formatDateTime(visit.createdAt, language)}</dd>
              </div>
            </dl>
            <div className="lms-visit-actions">
              <Button variant="secondary" size="sm" onClick={openEditDialog}>
                {t('visitsScreen.detail.editOperational')}
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={() => {
                  setPageError(undefined);
                  setDeleteOpen(true);
                }}
              >
                {t('visitsScreen.detail.delete')}
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={!canRecordPayment}
                // Disabled truthfulness (A-07): the accessible name becomes
                // the localized reason; the tooltip carries the same text.
                aria-label={
                  !canRecordPayment
                    ? !totalResolved
                      ? t('totalsBand.partialChip')
                      : t('visitsScreen.detail.newPaymentZeroHint')
                    : undefined
                }
                title={
                  !totalResolved
                    ? t('totalsBand.partialHint')
                    : !outstandingPositive
                      ? t('visitsScreen.detail.newPaymentZeroHint')
                      : undefined
                }
                onClick={() => {
                  setPagePaymentError(undefined);
                  setAddPaymentOpen(true);
                }}
              >
                {t('visitsScreen.detail.addPayment')}
              </Button>
            </div>
            {pageError !== undefined ? (
              <p role="alert" style={{ color: 'var(--color-error)', margin: 0 }}>
                {pageError}
              </p>
            ) : null}
          </section>

          {editWarnings.length > 0 ? (
            <div role="status" className="lms-customer-warnings">
              {editWarnings.map((line, index) => (
                <p key={index} style={{ margin: 0 }}>
                  {line}
                </p>
              ))}
            </div>
          ) : null}

          <section className="lms-card" aria-label={t('visitsScreen.detail.totals')}>
            <h2 className="lms-page-header__subtitle" style={{ margin: 0 }}>
              {t('visitsScreen.detail.totals')}
            </h2>
            <TotalsBand totals={visit.totals} />
          </section>

          <section className="lms-card" aria-label={t('visitsScreen.detail.itemsSection')}>
            <h2 className="lms-page-header__subtitle" style={{ margin: 0 }}>
              {t('visitsScreen.detail.itemsSection')}
            </h2>
            <Table
              columns={itemColumns}
              rows={visit.lineItems}
              getRowId={(row) => row.id}
              caption={t('visitsScreen.detail.itemsSection')}
              emptyTitle={t('table.empty')}
              zebra={true}
            />
          </section>

          <section className="lms-card" aria-label={t('visitsScreen.detail.paymentsSection')}>
            <h2 className="lms-page-header__subtitle" style={{ margin: 0 }}>
              {t('visitsScreen.detail.paymentsSection')}
            </h2>
            {pagePaymentError !== undefined ? (
              <p role="alert" style={{ color: 'var(--color-error)', margin: 0 }}>
                {pagePaymentError}
              </p>
            ) : null}
            {visit.payments.length === 0 ? (
              <p className="lms-page-header__subtitle" style={{ margin: 0 }}>
                {t('visitsScreen.detail.paymentsEmpty')}
              </p>
            ) : (
              <Table
                columns={paymentColumns}
                rows={visit.payments}
                getRowId={(row) => row.id}
                caption={t('visitsScreen.detail.paymentsSection')}
                zebra={true}
                stickyHeader={false}
                emptyTitle={t('table.empty')}
              />
            )}
          </section>

         {/* ---- settlements section RETIRED to a code comment (2026-10-28) ----
              The settlements (تسوية مُعتمد للمستحق) section at the bottom of
              the visit record is intentionally NOT rendered anymore. The
              whole original block below stays verbatim inside this comment
              for a later re-enable; the totals band (المُسوّى/الباقي) and all
              other sections are untouched, and the paid/settled/outstanding
              math keeps coming from the server exactly as before.

              ---- settlements ledger (wave DR-52): NEVER a payments row ----
          <section className="lms-card" aria-label={t('visitsScreen.detail.settlementsSection')}>
            <h2 className="lms-page-header__subtitle" style={{ margin: 0 }}>
              {t('visitsScreen.detail.settlementsSection')}
            </h2>
            <p className="lms-report-meta" style={{ margin: 0 }}>
              {t('visitsScreen.detail.settlementsHint')}
            </p>
            {visit.adjustments.length === 0 ? (
              <p className="lms-page-header__subtitle" style={{ margin: 0 }}>
                {t('visitsScreen.detail.settlementsEmpty')}
              </p>
            ) : (
              <Table
                columns={adjustmentColumns}
                rows={visit.adjustments}
                getRowId={(row) => row.id}
                caption={t('visitsScreen.detail.settlementsSection')}
                zebra={true}
                stickyHeader={false}
                emptyTitle={t('table.empty')}
              />
            )}
            <div className="lms-visit-actions">
              <Button
                variant="primary"
                size="sm"
                disabled={!outstandingPositive}
                title={!outstandingPositive ? t('visitsScreen.detail.newPaymentZeroHint') : undefined}
                onClick={() => {
                  setAdjustmentError(undefined);
                  setAddAdjustmentOpen(true);
                }}
              >
                {t('visitsScreen.detail.addSettlement')}
              </Button>
            </div>
          </section>
          ---- end retired settlements section ---- */}
        </div>
      ) : null}

      {/* ONE expanded edit dialog (completion DR-69): shared patient record
       * (confirm-gated), visit-specific fields, line items, approved total —
       * saved as ONE atomic PATCH. The visit instant is system-owned (DR-67). */}
      {editDialogOpen ? (
        <div
          className="lms-dialog__overlay"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget && !editSaving) {
              setEditDialogOpen(false);
            }
          }}
        >
          <div
            className="lms-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={t('visitsScreen.detail.editOperational')}
          >
            <h2 className="lms-dialog__title">{t('visitsScreen.detail.editOperational')}</h2>
            <div className="lms-dialog__body">
              {/* -- shared patient record: reflects on ALL visits of the record -- */}
              <FieldGroup title={t('visitsScreen.detail.editCustomerSection')}>
                <p className="lms-input__helper" style={{ margin: 0 }}>
                  {t('visitsScreen.detail.customerReflectNote')}
                </p>
                <div className="lms-form-grid">
                  <Input
                    label={t('customersScreen.form.name')}
                    value={editDraft.customerName}
                    error={editFieldErrors['customer.name'] ?? liveCustomerName}
                    required={true}
                    srLabel={t('input.requiredMark')}
                    onChange={(event) => {
                      setEditDraft({ ...editDraft, customerName: event.target.value });
                      runEditNameRule(event.target.value, false);
                    }}
                    onBlur={(event) => runEditNameRule(event.target.value, true)}
                  />
                  <Input
                    label={t('customersScreen.form.phone')}
                    value={editDraft.customerPhone}
                    error={editFieldErrors['customer.phone'] ?? liveCustomerPhone}
                    required={true}
                    srLabel={t('input.requiredMark')}
                    inputMode="tel"
                    onChange={(event) => {
                      setEditDraft({ ...editDraft, customerPhone: event.target.value });
                      runEditPhoneRule(event.target.value, false);
                    }}
                    onBlur={(event) => runEditPhoneRule(event.target.value, true)}
                  />
                </div>
              </FieldGroup>

              {/* -- visit-specific fields (THIS visit only) — create/edit
                   parity: required doctor + gender radios + the THREE-part
                   age, loaded from the stored visit (legacy empty values load
                   empty; nothing is defaulted) -- */}
              <FieldGroup title={t('visitsScreen.detail.editVisitSection')}>
                <div className="lms-visit-operational--agerow">
                  <div className="lms-visit-operational--agerow__top">
                    <Input
                      label={t('visitsScreen.new.doctorName')}
                      helper={t('visitsScreen.new.doctorNameHelper')}
                      maxLength={255}
                      value={editDraft.doctorName}
                      error={editFieldErrors.doctorName ?? doctorError}
                      required={true}
                      srLabel={t('input.requiredMark')}
                      onChange={(event) => {
                        setEditDraft({ ...editDraft, doctorName: event.target.value });
                        if (event.target.value.trim() !== '') {
                          setDoctorError(undefined);
                        }
                      }}
                    />
                    {/* The gender mirrors the new-visit radio pair (ذكر /
                        أنثى) — native radios, NO pre-selected default. */}
                    <div className="lms-field lms-visit-gender" data-testid="gender-radios">
                      <p className="lms-input__label" id="visit-gender-label">
                        {t('visitsScreen.new.genderLabel')}{' '}
                        <span className="lms-input__required" aria-hidden="true">
                          *
                        </span>
                      </p>
                      <div
                        className="lms-visit-gender__options"
                        role="radiogroup"
                        aria-labelledby="visit-gender-label"
                        aria-required="true"
                        data-testid="gender-radiogroup"
                      >
                        <label className="lms-visit-gender__option">
                          <input
                            type="radio"
                            name="visit-edit-gender"
                            value="male"
                            checked={editDraft.gender === 'male'}
                            onChange={(event) => {
                              setEditDraft({
                                ...editDraft,
                                gender: event.currentTarget.value as EditDialogDraft['gender'],
                              });
                              setGenderError(undefined);
                            }}
                            data-testid="gender-male"
                          />
                          <span>{t('gender.male')}</span>
                        </label>
                        <label className="lms-visit-gender__option">
                          <input
                            type="radio"
                            name="visit-edit-gender"
                            value="female"
                            checked={editDraft.gender === 'female'}
                            onChange={(event) => {
                              setEditDraft({
                                ...editDraft,
                                gender: event.currentTarget.value as EditDialogDraft['gender'],
                              });
                              setGenderError(undefined);
                            }}
                            data-testid="gender-female"
                          />
                          <span>{t('gender.female')}</span>
                        </label>
                      </div>
                      <p
                        className={
                          genderError !== undefined
                            ? 'lms-field__line lms-field__line--error'
                            : 'lms-field__line'
                        }
                        aria-live="polite"
                      >
                        {genderError ?? t('visitsScreen.new.genderPlaceholder')}
                      </p>
                    </div>
                  </div>
                  <div className="lms-visit-operational--agerow__bottom">
                    {/* ONE «العمر» heading above the three labeled fields —
                        the new-visit layout, with the same rules. */}
                    <p className="lms-input__label lms-visit-agegroup__heading">
                      {t('visitsScreen.new.ageGroupLabel')}{' '}
                      <span className="lms-input__required" aria-hidden="true">
                        *
                      </span>
                    </p>
                    <Input
                      label={t('visitsScreen.new.patientAgeYears')}
                      value={editDraft.ageYears}
                      inputMode="numeric"
                      maxLength={3}
                      data-testid="age-years"
                      error={ageComponentLive.years}
                      required={true}
                      srLabel={t('input.requiredMark')}
                      onChange={(event) => {
                        setEditDraft({ ...editDraft, ageYears: event.target.value });
                        runEditAgeComponentRule('years', event.target.value, false);
                        setAgeError(undefined);
                      }}
                      onBlur={(event) => runEditAgeComponentRule('years', event.target.value, true)}
                    />
                    <Input
                      label={t('visitsScreen.new.patientAgeMonths')}
                      value={editDraft.ageMonths}
                      inputMode="numeric"
                      maxLength={2}
                      data-testid="age-months"
                      error={ageComponentLive.months}
                      required={true}
                      srLabel={t('input.requiredMark')}
                      onChange={(event) => {
                        setEditDraft({ ...editDraft, ageMonths: event.target.value });
                        runEditAgeComponentRule('months', event.target.value, false);
                        setAgeError(undefined);
                      }}
                      onBlur={(event) => runEditAgeComponentRule('months', event.target.value, true)}
                    />
                    <Input
                      label={t('visitsScreen.new.patientAgeDays')}
                      helper={ageError ?? t('visitsScreen.new.patientAgeHelperNew')}
                      value={editDraft.ageDays}
                      inputMode="numeric"
                      maxLength={2}
                      data-testid="age-days"
                      error={ageComponentLive.days}
                      required={true}
                      srLabel={t('input.requiredMark')}
                      onChange={(event) => {
                        setEditDraft({ ...editDraft, ageDays: event.target.value });
                        runEditAgeComponentRule('days', event.target.value, false);
                        setAgeError(undefined);
                      }}
                      onBlur={(event) => runEditAgeComponentRule('days', event.target.value, true)}
                    />
                  </div>
                </div>
              </FieldGroup>

              {/* -- line items: full replacement set (prices optional, DR-53) -- */}
              <FieldGroup title={t('visitsScreen.detail.editItemsSection')}>
                <p role="note" style={{ margin: 0 }}>
                  {t('visitsScreen.detail.editItemsWarning')}
                </p>
                <LineItemsEditor
                  rows={editDraft.rows}
                  onChange={(next) => setEditDraft({ ...editDraft, rows: next })}
                  nameLabel={t('visitsScreen.new.itemName')}
                  priceLabel={t('visitsScreen.new.itemPrice')}
                  addItemLabel={t('visitsScreen.new.addItem')}
                  removeItemLabel={t('visitsScreen.new.removeItem')}
                  requiredMark={t('input.requiredMark')}
                  priceHelper={t('visitsScreen.new.priceOptionalHint')}
                  rowErrorFor={(index, field) => rowItemErrors[index]?.[field]}
                  disabled={editSaving}
                />
              </FieldGroup>

              {/* -- approved manual total (DR-52) -- */}
              <FieldGroup title={t('visitsScreen.detail.editFinancialSection')}>
                <Input
                  label={t('visitsScreen.new.manualTotal')}
                  helper={t('visitsScreen.detail.manualTotalEditHelper')}
                  inputMode="decimal"
                  value={editDraft.manualTotal}
                  error={editFieldErrors.manualTotal ?? liveManualTotal}
                  optionalMark={t('input.optionalMark')}
                  onChange={(event) => {
                    setEditDraft({ ...editDraft, manualTotal: event.target.value });
                    runEditManualRule(event.target.value, false);
                  }}
                  onBlur={(event) => runEditManualRule(event.target.value, true)}
                />
              </FieldGroup>

              {editDialogError !== undefined ? (
                <p role="alert" style={{ color: 'var(--color-error)', margin: 0 }}>
                  {editDialogError}
                </p>
              ) : null}
              <div className="lms-dialog__actions">
                <Button
                  variant="primary"
                  size="md"
                  loading={editSaving}
                  loadingLabel={t('button.loading')}
                  onClick={submitEdit}
                >
                  {t('dialog.confirm')}
                </Button>
                <Button
                  variant="outline"
                  size="md"
                  disabled={editSaving}
                  onClick={() => {
                    setEditDialogOpen(false);
                    setPendingCustomerEdit(undefined);
                  }}
                >
                  {t('dialog.cancel')}
                </Button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Explicit confirm for shared-record corrections (completion DR-69):
       * the name/phone change reflects on EVERY visit of the same record. */}
      <ConfirmDialog
        open={pendingCustomerEdit !== undefined}
        danger={false}
        title={t('visitsScreen.detail.customerEditConfirmTitle')}
        body={t('visitsScreen.detail.customerEditConfirmBody', {
          name: editDraft.customerName.trim(),
          phone: editDraft.customerPhone.trim(),
        })}
        confirmLabel={t('dialog.confirm')}
        cancelLabel={t('dialog.cancel')}
        onCancel={() => setPendingCustomerEdit(undefined)}
        onConfirm={() => {
          if (pendingCustomerEdit !== undefined) {
            void saveEdit(pendingCustomerEdit);
          }
        }}
      />

      {/* Settlement create dialog RETIRED with the settlements section
          (2026-10-28); original code kept verbatim inside this comment. */}
      {/*
      <div
        className="lms-dialog__overlay"
        role="presentation"
        onClick={(event) => {
          if (event.target === event.currentTarget && !adjustmentSaving) {
            setAddAdjustmentOpen(false);
          }
        }}
      >
        <div
          className="lms-dialog"
          role="dialog"
          aria-modal="true"
          aria-label={t('visitsScreen.detail.addSettlement')}
        >
          <h2 className="lms-dialog__title">{t('visitsScreen.detail.addSettlement')}</h2>
          <div className="lms-dialog__body">
            <p style={{ margin: 0 }}>
              {t('visitsScreen.detail.settlementMaxHint', {
                amount: visit !== undefined ? formatMoney(visit.totals.outstanding, language) : '0.00',
              })}
            </p>
            <Input
              label={t('payments.dialog.amountLabel')}
              value={adjustmentDraft.amount}
              inputMode="decimal"
              required={true}
              srLabel={t('input.requiredMark')}
              onChange={(event) => setAdjustmentDraft({ ...adjustmentDraft, amount: event.target.value })}
            />
            <Input
              label={t('visitsScreen.detail.settlementNote')}
              value={adjustmentDraft.note}
              maxLength={255}
              helper={t('visitsScreen.detail.settlementNoteHelper')}
              optionalMark={t('input.optionalMark')}
              onChange={(event) => setAdjustmentDraft({ ...adjustmentDraft, note: event.target.value })}
            />
            {adjustmentError !== undefined ? (
              <p role="alert" style={{ color: 'var(--color-error)', margin: 0 }}>
                {adjustmentError}
              </p>
            ) : null}
            <div className="lms-dialog__actions">
              <Button
                variant="primary"
                size="md"
                loading={adjustmentSaving}
                loadingLabel={t('button.loading')}
                onClick={() => void createSettlement()}
              >
                {t('dialog.confirm')}
              </Button>
              <Button
                variant="outline"
                size="md"
                disabled={adjustmentSaving}
                onClick={() => setAddAdjustmentOpen(false)}
              >
                {t('dialog.cancel')}
              </Button>
            </div>
          </div>
        </div>
      </div>
      */}

      <ConfirmDialog
        open={deleteOpen}
        danger={true}
        title={t('visitsScreen.detail.deleteTitle')}
        body={t('visitsScreen.detail.deleteBody')}
        confirmLabel={t('customersScreen.delete.confirm')}
        cancelLabel={t('dialog.cancel')}
        onCancel={() => setDeleteOpen(false)}
        onConfirm={() => void removeVisit()}
      />

      {/* Settlement delete ConfirmDialog RETIRED with the settlements section
          (2026-10-28); original code kept verbatim inside this comment. */}
      {/*
      <ConfirmDialog
        open={deleteAdjustmentTarget !== undefined}
        danger={true}
        title={t('visitsScreen.detail.settlementDeleteTitle')}
        body={
          deleteAdjustmentTarget !== undefined
            ? t('visitsScreen.detail.settlementDeleteBody', {
                amount: formatMoney(deleteAdjustmentTarget.amount, language),
              })
            : ''
        }
        confirmLabel={t('payments.delete.confirm')}
        cancelLabel={t('dialog.cancel')}
        onCancel={() => setDeleteAdjustmentTarget(undefined)}
        onConfirm={() => void removeSettlement()}
      />
      */}

      {/* ---- payment dialogs (FR-PAY-001/005/006) ---- */}
      <PaymentDialog
        open={addPaymentOpen}
        mode="create"
        outstanding={visit?.totals.outstanding ?? '0.00'}
        onClose={() => {
          if (!paymentActionBusy) {
            setAddPaymentOpen(false);
          }
        }}
        onSubmit={async (input: PaymentSubmitInput) => {
          if (visit === undefined) {
            return;
          }
          setPaymentActionBusy(true);
          try {
            await createPayment(queryClient, visit.id, input);
            setAddPaymentOpen(false);
          } finally {
            setPaymentActionBusy(false);
          }
        }}
      />
      {editPaymentTarget !== undefined ? (
        <PaymentDialog
          open={true}
          mode="edit"
          outstanding={visit?.totals.outstanding ?? '0.00'}
          payment={editPaymentTarget}
          onClose={() => {
            if (!paymentActionBusy) {
              setEditPaymentTarget(undefined);
            }
          }}
          onSubmit={async (input: PaymentSubmitInput) => {
            if (visit === undefined) {
              return;
            }
            setPaymentActionBusy(true);
            try {
              await editPayment(queryClient, editPaymentTarget.id, visit.id, input);
              setEditPaymentTarget(undefined);
            } finally {
              setPaymentActionBusy(false);
            }
          }}
        />
      ) : null}
      <ConfirmDialog
        open={deletePaymentTarget !== undefined}
        danger={true}
        title={t('payments.delete.title')}
        body={t('payments.delete.body', {
          amount: deletePaymentTarget !== undefined ? formatMoney(deletePaymentTarget.amount, language) : '',
        })}
        confirmLabel={t('payments.delete.confirm')}
        cancelLabel={t('dialog.cancel')}
        onCancel={() => setDeletePaymentTarget(undefined)}
        onConfirm={() => {
          const target = deletePaymentTarget;
          if (target === undefined || visit === undefined || paymentActionBusy) {
            return;
          }
          setPaymentActionBusy(true);
          confirmPaymentDelete(queryClient, target.id, visit.id)
            .then(() => setDeletePaymentTarget(undefined))
            .catch((error: unknown) => {
              setPagePaymentError(describeApiError(error).message);
              setDeletePaymentTarget(undefined);
            })
            .finally(() => setPaymentActionBusy(false));
        }}
      />

      {visitQuery.isFetching && !visitQuery.isLoading ? (
        <div style={{ position: 'fixed', insetBlockEnd: 'var(--space-4)', insetInlineEnd: 'var(--space-4)' }}>
          <Spinner label={t('button.loading')} size="sm" />
        </div>
      ) : null}
    </>
  );
}
