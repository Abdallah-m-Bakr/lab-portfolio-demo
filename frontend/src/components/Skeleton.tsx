import './skeleton.css';

/**
 * Skeleton (DESIGN_SYSTEM §7 "Loading indicators"): shimmer blocks for
 * initial page loads only (§6). Shimmer is gradient-position motion — the
 * explicitly allowed exception in §6; reduced motion renders static blocks.
 */

export interface SkeletonProps {
  /** Number of shimmery lines/rows to render. */
  lines?: number;
  /** Table-like row skeleton (wider blocks). */
  variant?: 'text' | 'table';
  className?: string;
}

export function Skeleton({ lines = 3, variant = 'text', className }: SkeletonProps): React.JSX.Element {
  const items = Array.from({ length: lines }, (_, index) => index + 1);
  return (
    <div
      role="status"
      aria-live="polite"
      className={
        variant === 'table'
          ? `lms-skeleton lms-skeleton--table ${className ?? ''}`
          : `lms-skeleton ${className ?? ''}`
      }
    >
      {items.map((line) => (
        <span key={line} className="lms-skeleton__line" aria-hidden="true" />
      ))}
    </div>
  );
}
