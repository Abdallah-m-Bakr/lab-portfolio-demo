import './card.css';

/**
 * Card (DESIGN_SYSTEM §7): surface token, radius 12px, padding 16/24, 1px
 * `--color-border`. `elevated` adds only the approved `--shadow-1`.
 */

export interface CardProps {
  children: React.ReactNode;
  elevated?: boolean;
  className?: string;
}

export function Card({ children, elevated = false, className }: CardProps): React.JSX.Element {
  return (
    <div
      className={elevated ? `lms-card lms-card--elevated ${className ?? ''}` : `lms-card ${className ?? ''}`}
    >
      {children}
    </div>
  );
}
