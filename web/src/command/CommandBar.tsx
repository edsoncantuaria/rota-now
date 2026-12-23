import {
  Bell,
  Download,
  History,
  KeyRound,
  Webhook,
  LogOut,
  Map as MapIcon,
  Plus,
  Route,
  Search,
  Settings,
  ShieldAlert,
  Store,
  Tags,
  Upload,
  Users,
  Waypoints,
} from 'lucide-react';
import { Ellipsis, X } from 'lucide';
import { useState, type ReactNode } from 'react';
import { useI18n, type Key } from '../i18n';
import { api } from '../lib/api';
import type { LiveState } from '../lib/live';
import {
  Button,
  buttonClass,
  cx,
  IconButton,
  LanguagePicker,
  Logo,
  ThemeToggle,
  useDismiss,
} from '../ui/base';
import { StateIcon } from '../ui/StateIcon';

export type Panel =
  'planner' | 'history' | 'stores' | 'team' | 'settings' | 'risk' | 'access' | 'integrations';

export async function signOut(): Promise<void> {
  await api('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
  location.assign('/login');
}

const SECTIONS: { panel: Panel | null; label: Key; icon: typeof Route }[] = [
  { panel: null, label: 'nav.operation', icon: MapIcon },
  { panel: 'planner', label: 'nav.planner', icon: Route },
  { panel: 'risk', label: 'nav.risk', icon: ShieldAlert },
  { panel: 'history', label: 'nav.history', icon: History },
];

export function CommandBar({
  active,
  live,
  alertCount,
  alertsOpen,
  onAlerts,
  onSearch,
  onOptimize,
  onNew,
  onPanel,
  onImport,
  onLabels,
  readOnly,
  admin,
}: {
  /** Open panel; null is the live operation. */
  active: Panel | null;
  live: LiveState;
  alertCount: number;
  alertsOpen: boolean;
  onAlerts: () => void;
  onSearch: () => void;
  onOptimize: () => void;
  onNew: () => void;
  onPanel: (panel: Panel | null) => void;
  onImport: () => void;
  onLabels: () => void;
  readOnly: boolean;
  admin: boolean;
}) {
  const { t } = useI18n();
  const [menu, setMenu] = useState(false);
  const ref = useDismiss(menu, () => setMenu(false));
  const liveLabel = t(`live.${live}`);
  // The planner has its own "load open loads"; the shortcut would be a second copy of it.
  const canOptimize = !readOnly && active !== 'planner';

  const item = (icon: ReactNode, key: Key, action: () => void) => (
    <button
      type="button"
      role="menuitem"
      className="flex min-h-10 w-full items-center gap-2.5 rounded-[2px] px-2.5 text-left hover:bg-wash"
      onClick={() => {
        setMenu(false);
        action();
      }}
    >
      {icon}
      {t(key)}
    </button>
  );

  const sections = (className: string) => (
    <nav aria-label={t('nav.label')} className={className}>
      {SECTIONS.map(({ panel, label, icon: Icon }) => (
        <button
          key={label}
          type="button"
          aria-current={active === panel ? 'page' : undefined}
          onClick={() => onPanel(panel)}
          className={cx(
            'relative flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-[3px] px-1 text-[11px] font-semibold whitespace-nowrap lg:min-h-10 lg:flex-none lg:flex-row lg:gap-1.5 lg:px-3 lg:text-[13px]',
            active === panel ? 'bg-wash text-ink' : 'text-soft hover:bg-wash/60 hover:text-ink',
          )}
        >
          <Icon size={16} aria-hidden="true" />
          {t(label)}
          {active === panel && (
            <span
              aria-hidden="true"
              className="anim-fade absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-route"
            />
          )}
        </button>
      ))}
    </nav>
  );

  const divider = (className: string) => (
    <span aria-hidden="true" className={cx('h-6 w-px shrink-0 bg-line', className)} />
  );

  return (
    <header className="pointer-events-none absolute inset-x-2 top-2 z-30 md:inset-x-4 md:top-4">
      {/* One sheet: on phones the sections are its second row. */}
      <div className="sheet ticks pointer-events-auto">
        <div className="relative z-10 flex h-[52px] items-center gap-1 px-2 md:gap-1.5 md:px-3">
          <span className="hidden sm:block">
            <Logo href="/app" />
          </span>
          <span className="sm:hidden">
            <Logo href="/app" compact />
          </span>
          {divider('mx-1 hidden lg:block')}
          {sections('hidden gap-1 lg:flex')}
          <span className="flex-1" />
          <span
            className="flex items-center gap-1.5 px-1.5 text-xs text-soft"
            role="status"
            title={liveLabel}
            data-testid="connection"
            data-state={live}
          >
            <span
              aria-hidden="true"
              className={cx('size-2 rounded-full', live === 'live' ? 'bg-route' : 'bg-warn')}
            />
            <span className="sr-only xl:not-sr-only">{liveLabel}</span>
          </span>
          {readOnly && (
            <span className="eyebrow rounded-[2px] border border-line px-1.5 py-0.5">
              {t('bar.viewerBadge')}
            </span>
          )}
          <button
            type="button"
            onClick={onSearch}
            className="flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-[3px] px-2 text-soft hover:bg-wash hover:text-ink md:min-h-10 md:min-w-10 2xl:w-64 2xl:justify-start 2xl:border 2xl:border-line"
          >
            <Search size={16} />
            <span className="sr-only text-[13px] 2xl:not-sr-only 2xl:truncate">
              {t('bar.search')}
            </span>
            <kbd
              aria-hidden="true"
              className="num ml-auto hidden rounded-[2px] border border-line px-1 text-[10px] whitespace-nowrap 2xl:block"
            >
              Ctrl K
            </kbd>
          </button>
          <IconButton
            label={`${t('bar.alerts')}: ${alertCount}`}
            aria-expanded={alertsOpen}
            onClick={onAlerts}
            className="relative max-md:!size-11"
          >
            <Bell size={18} />
            {alertCount > 0 && (
              <span className="num absolute top-0.5 right-0.5 min-w-4 rounded-full bg-danger px-1 text-[10px] leading-4 font-bold text-danger-ink">
                {alertCount}
              </span>
            )}
          </IconButton>
          {divider('mx-1 hidden md:block')}
          {!readOnly && (
            <>
              {canOptimize && (
                <Button className="!hidden md:!inline-flex" onClick={onOptimize}>
                  <Waypoints size={16} />
                  <span className="sr-only xl:not-sr-only">{t('bar.optimize')}</span>
                </Button>
              )}
              <Button
                variant="primary"
                className="!px-2.5 max-md:!size-11 md:!px-3.5"
                onClick={onNew}
              >
                <Plus size={16} />
                <span className="hidden sm:inline">{t('bar.newDelivery')}</span>
                <span className="sr-only sm:hidden">{t('bar.newDelivery')}</span>
              </Button>
            </>
          )}
          <div ref={ref} className="relative">
            <IconButton
              label={t('bar.menu')}
              aria-haspopup="menu"
              aria-expanded={menu}
              className="max-md:!size-11"
              onClick={() => setMenu((v) => !v)}
            >
              <StateIcon icon={menu ? X : Ellipsis} size={18} />
            </IconButton>
            {menu && (
              <div
                role="menu"
                aria-label={t('bar.menu')}
                className="sheet anim-pop origin-top-right absolute right-0 mt-2 max-h-[75dvh] w-60 overflow-auto !bg-sheet p-1"
              >
                {/* Wider screens already have the button in the bar. */}
                {canOptimize && (
                  <div className="md:hidden">
                    {item(<Waypoints size={16} />, 'bar.optimize', onOptimize)}
                  </div>
                )}
                {item(<Tags size={16} />, 'menu.labels', onLabels)}
                {item(<Store size={16} />, 'menu.stores', () => onPanel('stores'))}
                {item(<KeyRound size={16} />, 'menu.access', () => onPanel('access'))}
                {item(<Users size={16} />, 'menu.team', () => onPanel('team'))}
                {admin &&
                  item(<Webhook size={16} />, 'menu.integrations', () => onPanel('integrations'))}
                {item(<Settings size={16} />, 'menu.settings', () => onPanel('settings'))}
                <hr className="my-1 border-line" />
                {!readOnly && item(<Upload size={16} />, 'menu.import', onImport)}
                <a
                  role="menuitem"
                  className={buttonClass('quiet', '!w-full !justify-start !px-2.5 !font-normal')}
                  href="/api/orders/export?format=csv"
                  download
                >
                  <Download size={16} />
                  {t('menu.exportCsv')}
                </a>
                <hr className="my-1 border-line" />
                <div className="flex items-center justify-between px-1">
                  <LanguagePicker />
                  <ThemeToggle />
                </div>
                <hr className="my-1 border-line" />
                {item(<LogOut size={16} />, 'menu.signOut', () => void signOut())}
              </div>
            )}
          </div>
        </div>
        {sections('flex gap-1 border-t border-line p-1 lg:hidden')}
      </div>
    </header>
  );
}
