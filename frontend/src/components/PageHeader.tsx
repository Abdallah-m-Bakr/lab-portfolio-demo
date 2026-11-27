import './page-header.css';

/**
 * PageHeader (DESIGN_SYSTEM §7): H1 + small subtitle + action buttons
 * end-aligned (logical `margin-inline-start:auto`), auto-mirrored in RTL.
 */

export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}

export function PageHeader({ title, subtitle, actions }: PageHeaderProps): React.JSX.Element {
  return (
    <header className="lms-page-header">
      <div className="lms-page-header__titles">
        <h1 className="lms-page-header__title">{title}</h1>
        {subtitle !== undefined ? <p className="lms-page-header__subtitle">{subtitle}</p> : null}
      </div>
      {actions !== undefined ? <div className="lms-page-header__actions">{actions}</div> : null}
    </header>
  );
}
