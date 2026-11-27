import type { LucideIcon, LucideProps } from 'lucide-react';

/**
 * Base icon primitive of the LMS icon system (DESIGN_SYSTEM.md §10).
 *
 * Rules enforced here:
 * - Size snaps to the standardized px scale (sm/md/lg) — no free-form sizes.
 * - Stroke width is uniform (2) across the system unless explicitly overridden.
 * - Color always follows `currentColor`, so icons re-theme automatically with
 *   the semantic text tokens (no hardcoded fills).
 * - Decorative by default: `aria-hidden="true"`. A control whose only content
 *   is an icon must provide its own accessible name (e.g. aria-label).
 *
 * Import glyphs from this module's barrel (`components/icons`), never directly
 * from `lucide-react` (enforced by ESLint `no-restricted-imports`).
 */

export type IconSize = 'sm' | 'md' | 'lg';

/** Standardized icon size scale in px, mirrored by the --icon-size-* CSS tokens. */
export const ICON_SIZES_PX: Record<IconSize, number> = { sm: 16, md: 20, lg: 24 };

/** Uniform stroke width for every icon in the system. */
export const ICON_STROKE_WIDTH = 2;

/** Uniform gap (px) between an icon and its label inside a control. */
export const ICON_GAP_PX = 8;

export interface IconProps extends Omit<
  LucideProps,
  'size' | 'width' | 'height' | 'strokeWidth' | 'absoluteStrokeWidth' | 'nonScalingStroke'
> {
  /** The Lucide glyph to render (e.g. `Sun`). */
  icon: LucideIcon;
  /** Standardized size step; defaults to `md`. */
  size?: IconSize;
  /**
   * Rare escape hatch to override the uniform stroke width. Any deviation from
   * the documented defaults must be recorded in DESIGN_SYSTEM.md §10 first.
   */
  strokeWidth?: number;
}

export function Icon({
  icon: Glyph,
  size = 'md',
  strokeWidth = ICON_STROKE_WIDTH,
  ...rest
}: IconProps): React.JSX.Element {
  return <Glyph size={ICON_SIZES_PX[size]} strokeWidth={strokeWidth} aria-hidden="true" {...rest} />;
}
