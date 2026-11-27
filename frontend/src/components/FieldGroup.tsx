import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { Icon, ChevronDown } from './icons';
import './field-group.css';

/**
 * FieldGroup (wave-2 layout review, DR-65): a collapsible logical section of a
 * form. Large forms are split into such sections so the ESSENTIAL part of the
 * screen stays reachable while optional groups can be folded without hiding
 * anything the operator actually needs to see (default-open is decided per
 * form — e.g. optional patient details OPEN, secondary affordances CLOSED).
 *
 * Semantics: a real button with aria-expanded + aria-controls on a labelled
 * region; keyboard/focus behave like any control; the chevron is purely a
 * rotation glyph, direction-neutral in RTL ("transform" only, no flip rule).
 */

export interface FieldGroupProps {
  title: string;
  /** Starts collapsed only where the section is secondary (default OPEN). */
  defaultOpen?: boolean;
  children: ReactNode;
}

export function FieldGroup({ title, defaultOpen = true, children }: FieldGroupProps): React.JSX.Element {
  const panelId = useId();
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="lms-field-group">
      <button
        type="button"
        className="lms-field-group__head"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="lms-field-group__title">{title}</span>
        <Icon
          icon={ChevronDown}
          size="sm"
          className={
            open ? 'lms-field-group__chevron lms-field-group__chevron--open' : 'lms-field-group__chevron'
          }
        />
      </button>
      {open ? (
        <div className="lms-field-group__body" id={panelId} role="group" aria-label={title}>
          {children}
        </div>
      ) : null}
    </div>
  );
}
