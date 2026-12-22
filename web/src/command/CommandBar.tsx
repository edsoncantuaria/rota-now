import {
  Bell,
  Download,
  Ellipsis,
  History,
  LogOut,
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

export type Filter = 'all' | 'pending' | 'moving' | 'late' | 'done';
export type Panel = 'planner' | 'history' | 'stores' | 'team' | 'settings' | 'risk';

export const FILTERS: Filter[] = ['all', 'pending', 'moving', 'late', 'done'];

export async function signOut(): Promise<void> {
  await api('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
  location.assign('/login');
}

export function CommandBar({
  filter,
  counts,
  onFilter,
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
}: {
  filter: Filter;
  counts: Record<Filter, number>;
  onFilter: (filter: Filter) => void;
  live: LiveState;
  alertCount: number;
  alertsOpen: boolean;
  onAlerts: () => void;
  onSearch: () => void;
  onOptimize: () => void;
  onNew: () => void;
  onPanel: (panel: Panel) => void;
  onImport: () => void;
  onLabels: () => void;
  readOnly: boolean;
}) {
  const { t } = useI18n();
  const [menu, setMenu] = useState(false);
  const ref = useDismiss(menu, () => setMenu(false));
  const liveLabel = t(`live.${live}`);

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

  return (
    <header className="pointer-events-none absolute inset-x-2 top-2 z-30 flex flex-col gap-2 md:inset-x-4 md:top-4">
      <div className="sheet ticks pointer-events-auto flex h-[48px] items-center gap-1 px-2 md:gap-2 md:px-3">
        <span className="hidden sm:block">
          <Logo href="/" />
        </span>
        <span className="sm:hidden">
          <Logo href="/" compact />
        </span>
        <span aria-hidden="true" className="hidden h-6 w-px bg-line sm:block" />
        <button
          type="button"
          onClick={onSearch}
          className="flex min-h-10 min-w-10 items-center gap-2 rounded-[3px] px-2 text-soft hover:bg-wash xl:w-56 xl:border xl:border-line"
        >
          <Search size={16} />
          <span className="sr-only text-[13px] xl:not-sr-only xl:truncate">{t('bar.search')}</span>
          <kbd
            aria-hidden="true"
            className="num ml-auto whitespace-nowrap hidden rounded-[2px] border border-line px-1 text-[10px] xl:block"
          >
            Ctrl K
          </kbd>
        </button>
        <nav aria-label={t('bar.filters')} className="hidden min-w-0 gap-0.5 lg:flex">
          {FILTERS.map((id) => (
            <Chip
              key={id}
              id={id}
              active={filter === id}
              count={counts[id]}
              onClick={() => onFilter(id)}
            />
          ))}
        </nav>
        <span
          className="ml-auto flex items-center gap-1.5 text-xs text-soft"
          role="status"
          title={liveLabel}
          data-testid="connection"
          data-state={live}
        >
          <span
            aria-hidden="true"
            className={cx('size-2 rounded-full', live === 'live' ? 'bg-route' : 'bg-warn')}
          />
          <span className="sr-only md:not-sr-only">{liveLabel}</span>
        </span>
        {readOnly && (
          <span className="eyebrow rounded-[2px] border border-line px-1.5 py-0.5">
            {t('bar.viewerBadge')}
          </span>
        )}
        <IconButton
          label={`${t('bar.alerts')}: ${alertCount}`}
          aria-expanded={alertsOpen}
          onClick={onAlerts}
          className="relative"
        >
          <Bell size={17} />
          {alertCount > 0 && (
            <span className="num absolute top-0.5 right-0.5 min-w-4 rounded-full bg-danger px-1 text-[10px] leading-4 font-bold text-danger-ink">
              {alertCount}
            </span>
          )}
        </IconButton>
        {!readOnly && (
          <>
            <Button className="!hidden md:!inline-flex" onClick={onOptimize}>
              <Waypoints size={15} />
              <span className="sr-only xl:not-sr-only">{t('bar.optimize')}</span>
            </Button>
            <Button variant="primary" className="!px-2.5 md:!px-3.5" onClick={onNew}>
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
            onClick={() => setMenu((v) => !v)}
          >
            <Ellipsis size={18} />
          </IconButton>
          {menu && (
            <div
              role="menu"
              aria-label={t('bar.menu')}
              className="sheet anim-rise absolute right-0 mt-2 max-h-[75dvh] w-60 overflow-auto !bg-sheet p-1"
            >
              {item(<Route size={16} />, 'menu.planner', () => onPanel('planner'))}
              {!readOnly && item(<Waypoints size={16} />, 'bar.optimize', onOptimize)}
              {item(<ShieldAlert size={16} />, 'menu.risk', () => onPanel('risk'))}
              {item(<Tags size={16} />, 'menu.labels', onLabels)}
              {item(<History size={16} />, 'menu.history', () => onPanel('history'))}
              {item(<Store size={16} />, 'menu.stores', () => onPanel('stores'))}
              {item(<Users size={16} />, 'menu.team', () => onPanel('team'))}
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
              <a
                role="menuitem"
                className={buttonClass('quiet', '!w-full !justify-start !px-2.5 !font-normal')}
                href="/api/orders/export?format=json"
                download
              >
                <Download size={16} />
                {t('menu.exportJson')}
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
      <nav
        aria-label={t('bar.filters')}
        className="pointer-events-auto flex gap-1 overflow-x-auto lg:hidden"
      >
        {FILTERS.map((id) => (
          <Chip
            key={id}
            id={id}
            active={filter === id}
            count={counts[id]}
            onClick={() => onFilter(id)}
            framed
          />
        ))}
      </nav>
    </header>
  );
}

function Chip({
  id,
  active,
  count,
  onClick,
  framed,
}: {
  id: Filter;
  active: boolean;
  count: number;
  onClick: () => void;
  framed?: boolean;
}) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cx(
        'flex min-h-10 shrink-0 items-center gap-1.5 rounded-[3px] px-2.5 text-[13px] font-semibold whitespace-nowrap lg:min-h-8',
        framed && !active && 'sheet !bg-sheet',
        active ? '!bg-ink text-paper' : 'text-soft hover:text-ink',
      )}
    >
      {t(`filter.${id}`)}
      <span
        className={cx('num text-[11px]', id === 'late' && count > 0 && !active && 'text-danger')}
      >
        {count}
      </span>
    </button>
  );
}
