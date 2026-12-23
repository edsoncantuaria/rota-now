import {
  History,
  LogOut,
  Plus,
  Route,
  Settings,
  Store,
  Sun,
  Upload,
  Users,
  Webhook,
  Waypoints,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { LOCALES, useI18n } from '../i18n';
import { useTheme } from '../lib/prefs';
import type { Courier, Order } from '../lib/types';
import { signOut, type Panel } from './CommandBar';
import type { PaletteItem } from './Palette';
import { isOpen } from './sequence';

const action = (id: string, label: string, icon: ReactNode, run: () => void): PaletteItem => ({
  id,
  group: 'palette.actions',
  label,
  icon,
  run,
});

export function usePaletteActions({
  viewer,
  onNew,
  onImport,
  onOptimize,
  onPanel,
}: {
  viewer: boolean;
  onNew: () => void;
  onImport: () => void;
  onOptimize: () => void;
  onPanel: (panel: Panel) => void;
}): PaletteItem[] {
  const { t, setLocale } = useI18n();
  const { theme, setTheme } = useTheme();
  const writing = viewer
    ? []
    : [
        action('new', t('bar.newDelivery'), <Plus size={16} />, onNew),
        action('optimize', t('bar.optimize'), <Waypoints size={16} />, onOptimize),
        action('import', t('menu.import'), <Upload size={16} />, onImport),
      ];
  return [
    ...writing,
    action('planner', t('menu.planner'), <Route size={16} />, () => onPanel('planner')),
    action('history', t('menu.history'), <History size={16} />, () => onPanel('history')),
    action('stores', t('menu.stores'), <Store size={16} />, () => onPanel('stores')),
    action('team', t('menu.team'), <Users size={16} />, () => onPanel('team')),
    action('settings', t('menu.settings'), <Settings size={16} />, () => onPanel('settings')),
    action('integrations', t('menu.integrations'), <Webhook size={16} />, () =>
      onPanel('integrations'),
    ),
    action('theme', t('palette.themeAction'), <Sun size={16} />, () =>
      setTheme(theme === 'dark' ? 'light' : 'dark'),
    ),
    ...LOCALES.map((l) =>
      action(
        `lang-${l.id}`,
        t('palette.langAction', { name: l.name }),
        <span aria-hidden="true" className={`fi fi-${l.flag}`} />,
        () => setLocale(l.id),
      ),
    ),
    action('out', t('menu.signOut'), <LogOut size={16} />, () => void signOut()),
  ];
}

/** Shown before anything is typed. */
export function recentItems(
  orders: Order[],
  couriers: Courier[],
  select: (next: { kind: 'order' | 'courier'; id: string }) => void,
): PaletteItem[] {
  return [
    ...orders
      .filter(isOpen)
      .slice(0, 5)
      .map((o) => ({
        id: `r-${o.id}`,
        group: 'palette.orders' as const,
        label: `${o.label} · ${o.customer}`,
        meta: o.address,
        run: () => select({ kind: 'order', id: o.id }),
      })),
    ...couriers.slice(0, 5).map((c) => ({
      id: `rc-${c.id}`,
      group: 'palette.couriers' as const,
      label: c.name,
      run: () => select({ kind: 'courier', id: c.id }),
    })),
  ];
}
