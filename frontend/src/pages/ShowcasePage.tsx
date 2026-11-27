import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Button,
  Card,
  ConfirmDialog,
  DateRangeField,
  EmptyState,
  ErrorState,
  Input,
  PageHeader,
  SearchField,
  Select,
  Skeleton,
  Spinner,
  Table,
  useToast,
  type DateRangeValue,
} from '../components';
import { formatDateTime, formatMoney } from '../i18n/formatters';
import './showcase.css';

/**
 * Design-system showcase (TASK §4.5, `/dev/ui`, hidden from primary nav):
 * exercises every base component so each primitive can be verified in the
 * 2×2 matrix (ar/en × light/dark) during browser verification (TASK §8).
 * All strings come from the central resources; all colors from tokens.
 */

interface DemoRow {
  id: string;
  customer: string;
  visitAtIso: string;
  total: string;
  statusKey: string;
}

const DEMO_ROWS: DemoRow[] = [
  { id: '1', customer: 'two', visitAtIso: '2026-10-01T10:15:00Z', total: '450', statusKey: 'paid' },
  { id: '2', customer: 'two', visitAtIso: '2026-10-03T18:40:00Z', total: '1234.5', statusKey: 'partial' },
  { id: '3', customer: 'three', visitAtIso: '2026-10-06T09:05:00Z', total: '75', statusKey: 'unpaid' },
];

function Section({ title, children }: { title: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <section className="lms-showcase__section">
      <h2 className="lms-showcase__section-title">{title}</h2>
      <div className="lms-showcase__section-body">{children}</div>
    </section>
  );
}

function DemoContent(): React.JSX.Element {
  const { t } = useTranslation();
  const toast = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dangerDialogOpen, setDangerDialogOpen] = useState(false);
  const [dialogResult, setDialogResult] = useState('');
  const [textValue, setTextValue] = useState('');
  const [searchValue, setSearchValue] = useState('');
  const [range, setRange] = useState<DateRangeValue>({ from: '', to: '' });

  const statuses: Record<string, string> = {
    paid: t('showcase.demo.tableRows.paid'),
    partial: t('showcase.demo.tableRows.partial'),
    unpaid: t('showcase.demo.tableRows.unpaid'),
  };

  return (
    <>
      <PageHeader title={t('showcase.heading')} subtitle={t('showcase.intro')} />
      <p className="lms-showcase__note">{t('showcase.note')}</p>

      <Section title={t('showcase.sections.buttons')}>
        <div className="lms-showcase__row">
          <Button variant="primary">{t('dialog.confirm')}</Button>
          <Button variant="secondary">{t('dialog.cancel')}</Button>
          <Button variant="outline">{t('errors.retry')}</Button>
          <Button variant="danger">{t('dialog.confirm')}</Button>
          <Button variant="ghost">{t('search.clear')}</Button>
          <Button variant="primary" loading loadingLabel={t('button.loading')} />
          <Button variant="primary" size="sm">
            sm
          </Button>
          <Button variant="primary" size="lg">
            lg
          </Button>
        </div>
      </Section>

      <Section title={t('showcase.sections.inputs')}>
        <div className="lms-showcase__row">
          <Input
            label={t('showcase.demo.inputLabel')}
            helper={t('showcase.demo.inputHelper')}
            value={textValue}
            onChange={(event) => setTextValue(event.target.value)}
          />
          <Input
            label={t('showcase.demo.inputErrorLabel')}
            required
            srLabel={t('input.requiredMark')}
            error={t('showcase.demo.inputError')}
          />
          <SearchField
            label={t('showcase.demo.searchLabel')}
            placeholder={t('showcase.demo.searchPlaceholder')}
            clearLabel={t('search.clear')}
            value={searchValue}
            onValueChange={setSearchValue}
            onClear={() => setSearchValue('')}
          />
        </div>
      </Section>

      <Section title={t('showcase.sections.select')}>
        <div className="lms-showcase__row">
          <Select
            label={t('showcase.demo.selectLabel')}
            options={[
              { value: 'one', label: t('showcase.demo.selectOptionOne') },
              { value: 'two', label: t('showcase.demo.selectOptionTwo') },
              { value: 'three', label: t('showcase.demo.selectOptionThree') },
            ]}
          />
        </div>
      </Section>

      <Section title={t('showcase.sections.dateRange')}>
        <DateRangeField
          legend={t('showcase.sections.dateRange')}
          fromLabel={t('dateRange.from')}
          toLabel={t('dateRange.to')}
          clearLabel={t('dateRange.clear')}
          presetLabel={t('dateRange.presetThisMonth')}
          orderErrorText={t('dateRange.orderError')}
          value={range}
          onChange={setRange}
        />
      </Section>

      <Section title={t('showcase.sections.dialog')}>
        <div className="lms-showcase__row">
          <Button variant="primary" onClick={() => setDialogOpen(true)}>
            {t('showcase.demo.openDialog')}
          </Button>
          <Button variant="danger" onClick={() => setDangerDialogOpen(true)}>
            {t('showcase.demo.openDangerDialog')}
          </Button>
          {dialogResult !== '' ? <span aria-live="polite">{dialogResult}</span> : null}
        </div>
        <ConfirmDialog
          open={dialogOpen}
          title={t('showcase.demo.dialogTitle')}
          body={t('showcase.demo.dialogBody')}
          confirmLabel={t('dialog.confirm')}
          cancelLabel={t('dialog.cancel')}
          onCancel={() => {
            setDialogOpen(false);
            setDialogResult(t('dialog.cancel'));
          }}
          onConfirm={() => {
            setDialogOpen(false);
            setDialogResult(t('dialog.confirm'));
          }}
        />
        <ConfirmDialog
          open={dangerDialogOpen}
          danger
          title={t('showcase.demo.dialogDangerTitle')}
          body={t('showcase.demo.dialogDangerBody')}
          confirmLabel={t('dialog.confirm')}
          cancelLabel={t('dialog.cancel')}
          onCancel={() => setDangerDialogOpen(false)}
          onConfirm={() => setDangerDialogOpen(false)}
        />
      </Section>

      <Section title={t('showcase.sections.toast')}>
        <div className="lms-showcase__row">
          <Button variant="outline" onClick={() => toast.show('success', t('showcase.demo.toasts.success'))}>
            {t('showcase.demo.triggers.success')}
          </Button>
          <Button variant="outline" onClick={() => toast.show('warning', t('showcase.demo.toasts.warning'))}>
            {t('showcase.demo.triggers.warning')}
          </Button>
          <Button variant="outline" onClick={() => toast.show('error', t('showcase.demo.toasts.error'))}>
            {t('showcase.demo.triggers.error')}
          </Button>
          <Button variant="outline" onClick={() => toast.show('info', t('showcase.demo.toasts.info'))}>
            {t('showcase.demo.triggers.info')}
          </Button>
        </div>
      </Section>

      <Section title={t('showcase.sections.table')}>
        <Table
          columns={[
            { key: 'customer', header: t('showcase.demo.tableColumns.customer') },
            { key: 'visitAt', header: t('showcase.demo.tableColumns.date') },
            { key: 'total', header: t('showcase.demo.tableColumns.total'), numeric: true },
            { key: 'status', header: t('showcase.demo.tableColumns.status') },
          ]}
          rows={DEMO_ROWS.map((row) => ({
            ...row,
            customer: t(`showcase.demo.tableRows.${row.customer}`),
            visitAt: formatDateTime(row.visitAtIso),
            total: formatMoney(row.total),
            status: statuses[row.statusKey] ?? row.statusKey,
          }))}
          getRowId={(row) => row.id}
          caption={t('showcase.sections.table')}
          emptyTitle={t('table.empty')}
          stickyHeader
          footer={t('showcase.demo.tableFooter')}
        />
        <div className="lms-showcase__row">
          <p>
            {t('showcase.demo.moneyLabel')}: <span className="lms-num">{formatMoney('450')}</span>{' '}
            {t('currency.label')}
          </p>
          <p>
            {t('showcase.demo.dateLabel')}:{' '}
            <span className="lms-num">{formatDateTime('2026-10-18T12:00:00Z')}</span>
          </p>
        </div>
      </Section>

      <Section title={t('showcase.sections.states')}>
        <div className="lms-showcase__grid">
          <Card>
            <h3 className="lms-showcase__block-title">{t('showcase.demo.cardTitle')}</h3>
            <p>{t('showcase.demo.cardBody')}</p>
            <div className="lms-showcase__block-actions">
              <Spinner label={t('button.loading')} />
            </div>
          </Card>
          <Card>
            <h3 className="lms-showcase__block-title">{t('button.loading')}</h3>
            <Skeleton lines={4} variant="table" />
          </Card>
          <Card>
            <EmptyState
              title={t('showcase.demo.emptyTitle')}
              description={t('showcase.demo.emptyDesc')}
              actionLabel={t('showcase.demo.emptyAction')}
              onAction={() => undefined}
            />
          </Card>
          <Card>
            <ErrorState
              title={t('showcase.demo.errorTitle')}
              description={t('showcase.demo.errorDesc')}
              retryLabel={t('errors.retry')}
              onRetry={() => undefined}
            />
          </Card>
        </div>
      </Section>

      <Section title={t('showcase.sections.tokens')}>
        <div className="lms-showcase__row">
          <p>{t('showcase.demo.fontSampleAr')}</p>
          <p>{t('showcase.demo.fontSampleEn')}</p>
          <p className="lms-showcase__hint">{t('showcase.demo.fontNote')}</p>
        </div>
        <div className="lms-showcase__swatches" aria-hidden="true">
          <span className="lms-showcase__swatch" style={{ background: 'var(--color-primary)' }}>
            {t('showcase.demo.colorPrimary')}
          </span>
          <span className="lms-showcase__swatch" style={{ background: 'var(--color-success)' }}>
            {t('showcase.demo.colorSuccess')}
          </span>
          <span className="lms-showcase__swatch" style={{ background: 'var(--color-warning)' }}>
            {t('showcase.demo.colorWarning')}
          </span>
          <span className="lms-showcase__swatch" style={{ background: 'var(--color-error)' }}>
            {t('showcase.demo.colorError')}
          </span>
          <span className="lms-showcase__swatch" style={{ background: 'var(--color-accent)' }}>
            {t('showcase.demo.colorAccent')}
          </span>
          <span className="lms-showcase__swatch" style={{ background: 'var(--color-info)' }}>
            {t('showcase.demo.colorInfo')}
          </span>
        </div>
      </Section>
    </>
  );
}

/**
 * Design-system showcase route (TASK §4.5, `/dev/ui`, hidden from primary
 * nav): exercises every base component so each primitive can be verified in
 * the 2×2 matrix (ar/en × light/dark) during browser verification (TASK §8).
 * All strings come from the central resources; all colors from tokens. The
 * toast provider is provided at the app root and consumed here via useToast.
 */
export function ShowcasePage(): React.JSX.Element {
  return (
    <div className="lms-showcase">
      <DemoContent />
    </div>
  );
}
