import { NavLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { LucideIcon } from './icons';
import { BarChart3, ClipboardList, Home, Icon, Search, Users } from './icons';
import './navigation.css';

/**
 * Navigation sidebar (DESIGN_SYSTEM §7): start-side sidebar with plain icons +
 * labels and an active-item primary tint; it mirrors automatically in RTL
 * (start side is the right edge in Arabic) and collapses to an icon rail on
 * narrow widths (<1280px per the responsive spec). Links use
 * `aria-current="page"` (NavLink built-in) + localized labels from resources.
 *
 * New-visit creation is NOT a nav item (DR-40): the top-level visits section
 * owns it — the visits list hosts the dedicated "زيارة جديدة" primary action,
 * and this sidebar keeps highlighting the visits item while its sub-pages
 * (list / new) are open.
 */

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Exact-match only (e.g. dashboard `/` must not consume roomier prefixes). */
  end?: boolean;
}

export interface NavigationProps {
  /** Accessible landmark name (caller-localized, e.g. t('nav.label')). */
  label: string;
}

/**
 * Item definitions in route order (reworked per the operator note: the
 * standalone global-search entry is GONE — the sidebar is FIVE entries now;
 * global-search capability lives in the analyses-search field's own page).
 * Labels resolve lazily inside the component so language switches re-localize
 * instantly (components take the resolved string at render time from the
 * resource-backed t() call in the layout).
 */
export function Navigation({ label }: NavigationProps): React.JSX.Element {
  const { t } = useTranslation();
  const items: NavItem[] = [
    { to: '/', label: t('nav.home'), icon: Home, end: true },
    { to: '/customers', label: t('nav.customers'), icon: Users },
    { to: '/visits', label: t('nav.visits'), icon: ClipboardList },
    { to: '/search/analyses', label: t('nav.searchAnalyses'), icon: Search },
    { to: '/reports', label: t('nav.reports'), icon: BarChart3 },
  ];

  return (
    <nav className="lms-nav" aria-label={label}>
      <ul className="lms-nav__list">
        {items.map((item) => (
          <li key={item.to} className="lms-nav__item">
            <NavLink
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                isActive ? 'lms-nav__link lms-nav__link--active' : 'lms-nav__link'
              }
            >
              <Icon icon={item.icon} size="lg" className="lms-nav__icon" />
              <span className="lms-nav__text">{item.label}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
