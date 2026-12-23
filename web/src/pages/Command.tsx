import { ListTodo, LocateFixed, Maximize, Map as MapIcon } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessPanel } from '../command/AccessPanel';
import { AlertsPanel } from '../command/Alerts';
import { CommandBar, type Panel } from '../command/CommandBar';
import { CourierDrawer } from '../command/CourierDrawer';
import { MapState } from '../command/MapState';
import { HistoryPanel } from '../command/HistoryPanel';
import { IntegrationsPanel } from '../command/IntegrationsPanel';
import { ImportOrders } from '../command/ImportOrders';
import { NewCourier } from '../command/NewCourier';
import { NewDelivery } from '../command/NewDelivery';
import { OrderDrawer } from '../command/OrderDrawer';
import { Palette } from '../command/Palette';
import { recentItems, usePaletteActions } from '../command/paletteItems';
import { frameFor } from '../command/camera';
import { Queue } from '../command/Queue';
import { ReplayBar } from '../command/ReplayBar';
import { isOpen } from '../command/sequence';
import { matches, type Filter } from '../command/filters';
import { buildScene } from '../command/scene';
import { SettingsPanel } from '../command/SettingsPanel';
import { StoresPanel } from '../command/StoresPanel';
import { TeamPanel } from '../command/TeamPanel';
import { useOperation } from '../command/useOperation';
import { LabelModal } from '../labels/LabelModal';
import type { LabelSelection } from '../labels/types';
import { Checklist } from '../onboarding/Checklist';
import { riskOverlay } from '../risk/overlay';
import { RiskPanel } from '../risk/RiskPanel';
import type { RiskRoute } from '../risk/types';
import { useRiskLayer } from '../risk/useRiskLayer';
import { useI18n } from '../i18n';
import { api } from '../lib/api';
import { useConfig } from '../lib/config';
import { requestLocation, useMyLocation } from '../lib/geolocation';
import { useStoredFlag } from '../lib/prefs';
import { useNow } from '../lib/motion';
import type { LatLng, PlanResult, Replay } from '../lib/types';
import { MapView } from '../map/MapView';
import { mapPicker } from '../planner/picking';
import { draftFromOrders, emptyDraft, toPlanRequest } from '../planner/model';
import { Planner, type Picking, type PlannerState } from '../planner/Planner';
import { Button } from '../ui/base';
import { useFeedback } from '../ui/overlay';

type Selection = { kind: 'order' | 'courier'; id: string; assign?: boolean } | null;

const emptyPlanner = (): PlannerState => ({
  step: 1,
  draft: emptyDraft(),
  result: null,
  planId: null,
  sent: null,
});

export default function Command() {
  const { t, errorText } = useI18n();
  const { toast } = useFeedback();
  const config = useConfig();
  const op = useOperation();
  const { data, viewer } = op;
  const [filter, setFilter] = useState<Filter>('all');
  const [queueOpen, setQueueOpen] = useStoredFlag('rotanow.queue', window.innerWidth >= 1280);
  const [tab, setTab] = useState<'orders' | 'couriers'>('orders');
  const [selection, setSelection] = useState<Selection>(null);
  const [panel, setPanel] = useState<Panel | null>(() => {
    const wanted = new URLSearchParams(location.search).get('panel');
    return wanted === 'history' ||
      wanted === 'team' ||
      wanted === 'planner' ||
      wanted === 'access' ||
      wanted === 'integrations'
      ? wanted
      : null;
  });
  const [modal, setModal] = useState<'new' | 'import' | 'courier' | null>(null);
  const [palette, setPalette] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [planner, setPlanner] = useState<PlannerState>(emptyPlanner);
  const [picking, setPicking] = useState<Picking | null>(null);
  const [replay, setReplay] = useState<Replay | null>(null);
  const [replayAt, setReplayAt] = useState(0);
  const [focus, setFocus] = useState<{ point: LatLng; name: string; key: number } | null>(null);
  const [radius, setRadius] = useState(80);
  const [comparison, setComparison] = useState<RiskRoute | null>(null);
  const [drawing, setDrawing] = useState<LatLng[] | null>(null);
  const [labels, setLabels] = useState<LabelSelection | null>(null);
  const risk = useRiskLayer(op.tick);
  const me = useMyLocation();
  const [follow, setFollow] = useState<{ id: string; paused: boolean } | null>(null);
  const [overview, setOverview] = useState(0);
  /** The default view is the whole state; "Fit" narrows it to the operation. */
  const [statewide, setStatewide] = useState(true);
  /** Focus: the one driver drawn on the map and listed in the queue. Null shows everyone. */
  const [solo, setSolo] = useState<string | null>(null);
  const now = useNow();

  useEffect(() => {
    if (panel !== 'risk') setDrawing(null);
  }, [panel]);

  useEffect(() => {
    api<{ settings: { geofenceRadiusM: number } }>('/api/settings').then(
      (res) => setRadius(res.settings.geofenceRadiusM),
      () => undefined,
    );
  }, [panel]);

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPalette((v) => !v);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  const select = useCallback((next: Selection) => {
    setSelection(next);
    setReplay(null);
    if (next) setFollow((f) => (f && f.id === next.id ? f : null));
    // Choosing another driver while focused moves the focus to them.
    if (next?.kind === 'courier') setSolo((current) => (current ? next.id : current));
    setAlertsOpen(false);
    if (next) {
      setPanel(null);
      setPicking(null);
      if (window.innerWidth < 768) setQueueOpen(false);
    }
  }, []);

  const openPanel = useCallback((next: Panel | null) => {
    setPanel(next);
    if (next) setFollow(null);
    setPicking(null);
    setReplay(null);
    setAlertsOpen(false);
    if (next && next !== 'planner') setSelection(null);
    if (next === 'planner' && window.innerWidth < 1100) setSelection(null);
    // A phone has room for one sheet: the queue steps aside, as it does for a load or driver.
    if (next && window.innerWidth < 768) setQueueOpen(false);
  }, []);

  const orders = data?.orders ?? [];
  const couriers = data?.couriers ?? [];
  const listed = useMemo(
    () => (solo ? orders.filter((o) => o.courier?.id === solo) : orders),
    [data, solo],
  );
  const counts = useMemo(
    () =>
      Object.fromEntries(
        (['all', 'pending', 'moving', 'late', 'done'] as Filter[]).map((f) => [
          f,
          listed.filter((o) => matches(o, f)).length,
        ]),
      ) as Record<Filter, number>,
    [listed],
  );
  const visible = useMemo(
    () =>
      listed
        .filter((o) => matches(o, filter))
        .sort(
          (a, b) => Number(b.status === 'late') - Number(a.status === 'late') || a.dueAt - b.dueAt,
        ),
    [listed, filter],
  );
  const openAlerts = op.alerts.filter((a) => a.status === 'open' && a.severity !== 'info');
  const unread = useMemo(
    () => new Set(op.unread.threads.map((th) => th.orderId ?? th.courierId)),
    [op.unread],
  );

  const followed = follow ? couriers.find((c) => c.id === follow.id) : undefined;
  const soloCourier = solo ? couriers.find((c) => c.id === solo) : undefined;
  /** On a phone the panels would cover the map being followed or focused. */
  const clearForMap = () => {
    if (window.innerWidth >= 768) return;
    setSelection(null);
    setQueueOpen(false);
  };
  const startFollow = (id: string) => {
    setFollow({ id, paused: false });
    clearForMap();
  };
  const startSolo = (id: string) => {
    setSolo(id);
    setFocus(null);
    clearForMap();
  };
  const fitView = () => {
    setFocus(null);
    setStatewide(false);
    setOverview((v) => v + 1);
  };
  const stateView = () => {
    setFocus(null);
    setStatewide(true);
    setOverview((v) => v + 1);
  };
  // Clearing the focus leaves a follow running; the camera stays on the followed driver.
  const showAll = () => {
    setSolo(null);
    fitView();
  };
  // Escape leaves one thing at a time: the follow, then the open panel, then the focus.
  useEffect(() => {
    if (!follow && !solo) return;
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (document.querySelector('[aria-modal="true"], [role="menu"], [role="listbox"]')) return;
      if (!follow && (selection || panel || alertsOpen || replay)) {
        // A drawer closes itself when the key comes from inside it; from elsewhere, close it here.
        if (selection && !(event.target as Element).closest('[role="dialog"]')) select(null);
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (follow) setFollow(null);
      else showAll();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [follow, solo, selection, panel, alertsOpen, replay]);

  const selectedOrder =
    selection?.kind === 'order' ? orders.find((o) => o.id === selection.id) : undefined;
  const selectedCourier =
    selection?.kind === 'courier' ? couriers.find((c) => c.id === selection.id) : undefined;
  const planning = panel === 'planner';

  const optimize = useCallback(async () => {
    const open = orders.filter(isOpen).slice(0, 30);
    if (open.length === 0) {
      toast(t('planner.noOpen'), 'bad');
      return;
    }
    const draft = draftFromOrders(open, null);
    setPlanner({ step: 2, draft, result: null, planId: null, sent: null });
    openPanel('planner');
    setSelection(null);
    toast(t('planner.prefilled', { n: open.length }));
    const request = toPlanRequest(draft, Date.now());
    if ('error' in request) return;
    try {
      const result = await api<PlanResult>('/api/routes/plan', { body: request.body });
      setPlanner((s) => (s.draft === draft ? { ...s, step: 3, result } : s));
    } catch (error) {
      toast(errorText(error), 'bad');
    }
  }, [orders, t]);

  const sketching = drawing !== null;
  const onMapClick = useMemo(() => {
    if (sketching) return (point: LatLng) => setDrawing((points) => [...(points ?? []), point]);
    return planning && picking
      ? mapPicker(picking, setPlanner, setPicking, (error) => toast(errorText(error), 'bad'))
      : undefined;
  }, [sketching, planning, picking]);

  const scene = useMemo(
    () =>
      buildScene({
        data,
        replay,
        replayAt,
        planner: planning ? planner : null,
        solo,
        visible,
        routes: op.courierRoutes,
        alerts: openAlerts,
        selection,
        radius,
        focus,
        now,
        t,
      }),
    [
      data,
      replay,
      replayAt,
      planning,
      planner,
      solo,
      visible,
      op.courierRoutes,
      op.alerts,
      selection,
      radius,
      focus,
      now,
      t,
    ],
  );

  // The camera only moves when what the dispatcher is looking at changes.
  const fit = useMemo(
    () =>
      frameFor({
        data,
        replay,
        planner: planning ? planner : null,
        focus,
        selectedOrder,
        selectedCourier,
        soloCourier,
        routes: op.courierRoutes,
        statewide,
      }),
    [
      data === null,
      replay,
      planning,
      planner.result,
      planner.draft,
      focus,
      selectedOrder?.id,
      selectedCourier?.id,
      solo,
      overview,
    ],
  );

  const overlay = useMemo(
    () => riskOverlay({ scene, comparison, drawing, alerts: openAlerts, layer: risk.zones, t }),
    [scene, comparison, drawing, op.alerts, risk.zones, t],
  );

  const printLabels = () => {
    const ids = orders.filter(isOpen).map((o) => o.id);
    if (ids.length === 0) return toast(t('label.none'), 'bad');
    setLabels({ orderIds: ids.slice(0, 100) });
  };

  // The answer of a driver reaches the dispatcher wherever they are on the board.
  const awaiting = useRef(new Set<string>());
  useEffect(() => {
    for (const p of op.proposals) {
      if (p.status === 'pending') awaiting.current.add(p.id);
      else if (awaiting.current.delete(p.id) && p.status !== 'canceled')
        toast(
          t('change.settled', { name: p.courierName, status: t(`change.status.${p.status}`) }),
          p.status === 'accepted' ? 'ok' : 'bad',
        );
    }
  }, [op.proposals]);

  const show = (point: LatLng, name: string) => setFocus({ point, name, key: Date.now() });

  const locate = async () => {
    const found = await requestLocation();
    // The empty name centres the map without adding a second pin over the marker.
    if (found.point) setFocus({ point: found.point, name: '', key: Date.now() });
    else toast(t(found.status === 'denied' ? 'location.denied' : 'location.unavailable'), 'bad');
  };

  const padding = useMemo(
    () => ({
      top: 100,
      bottom: replay ? 220 : 60,
      left: planning ? 460 : queueOpen ? 380 : 60,
      right: selection || (panel && !planning) ? 460 : 60,
    }),
    [planning, queueOpen, selection, panel, replay],
  );

  const actions = usePaletteActions({
    viewer,
    onNew: () => setModal('new'),
    onImport: () => setModal('import'),
    onOptimize: () => void optimize(),
    onPanel: openPanel,
  });
  const recent = recentItems(orders, couriers, select);

  const showQueue = queueOpen && !planning;

  return (
    <main className="fixed inset-0 overflow-hidden">
      <h1 className="sr-only">RotaNow · {t('nav.operation')}</h1>
      <MapView
        config={config}
        stops={scene.stops}
        couriers={scene.couriers}
        lines={overlay.lines}
        pins={overlay.pins}
        me={me.point}
        rings={scene.rings}
        zones={overlay.zones}
        onView={risk.onView}
        fit={overlay.fit ?? fit.points}
        fitKey={`${comparison?.audit_key ?? fit.key}:${data ? 'ready' : ''}:${overview}`}
        follow={follow && !follow.paused ? (followed?.position ?? null) : null}
        onUserMove={() => setFollow((f) => (f && !f.paused ? { ...f, paused: true } : f))}
        padding={padding}
        onClick={onMapClick}
        onStop={(id) => !planning && select({ kind: 'order', id: id.split(':')[0]! })}
        onCourier={(id) => select({ kind: 'courier', id })}
      />

      <CommandBar
        active={panel}
        live={op.live}
        alertCount={openAlerts.length}
        alertsOpen={alertsOpen}
        onAlerts={() => setAlertsOpen((v) => !v)}
        onSearch={() => setPalette(true)}
        onOptimize={() => void optimize()}
        onNew={() => setModal('new')}
        onPanel={openPanel}
        onImport={() => setModal('import')}
        onLabels={printLabels}
        readOnly={viewer}
        admin={op.session?.role === 'admin'}
      />

      {!selection && (!panel || planning) && !replay && (
        <div className="absolute top-[136px] right-3 z-10 flex gap-1.5 md:right-4 lg:top-[76px]">
          {(!follow || follow.paused) && !planning && (
            <Button
              className="sheet !bg-sheet max-md:!min-h-11"
              aria-label={t('location.fit')}
              onClick={fitView}
            >
              <Maximize size={16} />
              <span className="hidden sm:inline">{t('location.fit')}</span>
            </Button>
          )}
          {(!follow || follow.paused) && !planning && (
            <Button
              className="sheet !bg-sheet max-md:!min-h-11"
              aria-label={t('location.state')}
              onClick={stateView}
            >
              <MapIcon size={16} />
              <span className="hidden sm:inline">{t('location.state')}</span>
            </Button>
          )}
          <Button
            className="sheet !bg-sheet max-md:!min-h-11"
            aria-label={t('location.mine')}
            onClick={() => void locate()}
          >
            <LocateFixed size={16} />
            <span className="hidden sm:inline">{t('location.mine')}</span>
          </Button>
        </div>
      )}

      {op.failed && (
        <div
          role="alert"
          className="sheet absolute top-28 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 !bg-sheet px-4 py-2 md:top-20"
        >
          <span>{t('error.network')}</span>
          <Button onClick={() => void op.refresh()}>{t('common.retry')}</Button>
        </div>
      )}

      {showQueue && data && (
        <Queue
          tab={tab}
          onTab={setTab}
          orders={visible}
          couriers={couriers}
          routes={op.courierRoutes}
          allOrders={orders}
          focused={solo}
          proposals={op.proposals}
          selected={selection?.id ?? null}
          readOnly={viewer}
          unread={unread}
          onOrder={(id) => select({ kind: 'order', id })}
          onCourier={(id) => select({ kind: 'courier', id })}
          onAddCourier={() => setModal('courier')}
          onHide={() => setQueueOpen(false)}
          filter={filter}
          counts={counts}
          onFilter={setFilter}
        />
      )}

      {!showQueue && !planning && !selection && !panel && !replay && !follow && (
        <nav
          aria-label={t('queue.title')}
          className={
            solo
              ? 'absolute inset-x-2 bottom-28 z-10 flex justify-center gap-1.5 md:inset-x-auto md:left-4 xl:bottom-8'
              : 'absolute inset-x-2 bottom-7 z-10 flex justify-center gap-1.5 md:inset-x-auto md:bottom-8 md:left-4'
          }
        >
          <Button
            className="sheet !bg-sheet"
            data-testid="show-queue"
            onClick={() => setQueueOpen(true)}
          >
            <ListTodo size={16} />
            {t('queue.show')}
            <span className="num text-soft">{counts.all}</span>
          </Button>
        </nav>
      )}

      {selection?.kind === 'order' && data && (
        <OrderDrawer
          id={selection.id}
          tick={op.tick}
          readOnly={viewer}
          payments={data.payments}
          startAssign={!!selection.assign}
          compare={{ result: comparison, onResult: setComparison }}
          onLabel={() => setLabels({ orderIds: [selection.id] })}
          onClose={() => select(null)}
          onChanged={() => void op.refresh()}
          onCourier={(id) => select({ kind: 'courier', id })}
          proposals={op.proposals.filter((p) => p.orderId === selection.id)}
        />
      )}
      {(solo || (follow && followed)) && data && !replay && (
        <MapState
          courier={solo ? soloCourier : followed}
          focused={!!solo}
          following={follow && followed ? follow : null}
          stops={op.courierRoutes.find((r) => r.courierId === solo)?.stops.length ?? 0}
          raised={!!selection || !!panel || showQueue}
          onResume={() => follow && setFollow({ id: follow.id, paused: false })}
          onStopFollow={() => setFollow(null)}
          onShowAll={showAll}
        />
      )}
      {selectedCourier && data && !replay && (
        <CourierDrawer
          data={data}
          nextStop={op.courierRoutes.find((r) => r.courierId === selectedCourier.id)?.stops[0]}
          alerts={openAlerts}
          following={follow?.id === selectedCourier.id}
          onFollow={() => startFollow(selectedCourier.id)}
          focused={solo === selectedCourier.id}
          onFocus={() => startSolo(selectedCourier.id)}
          proposals={op.proposals.filter((p) => p.courierId === selectedCourier.id)}
          courier={selectedCourier}
          orders={orders}
          color={
            op.courierRoutes.find((r) => r.courierId === selectedCourier.id)?.color ?? '#0a7b5a'
          }
          tick={op.tick}
          readOnly={viewer}
          onClose={() => select(null)}
          onChanged={() => void op.refresh()}
          onOrder={(id) => select({ kind: 'order', id })}
          onLabels={() => setLabels({ courierId: selectedCourier.id })}
          onReplay={(next) => {
            setFollow(null);
            setReplay(next);
            setReplayAt(next.totals.endAt ?? 0);
          }}
        />
      )}
      {planning && (
        <Planner
          state={planner}
          onState={setPlanner}
          picking={picking}
          onPicking={setPicking}
          orders={orders}
          couriers={couriers}
          places={data?.stores ?? []}
          compare={{ result: comparison, onResult: setComparison }}
          plans={op.plans}
          proposals={op.proposals}
          readOnly={viewer}
          onClose={() => openPanel(null)}
          onChanged={() => void op.refresh()}
          onLoadOpen={() => void optimize()}
        />
      )}
      {panel === 'history' && (
        <HistoryPanel
          tick={op.tick}
          onOrder={(id) => select({ kind: 'order', id })}
          onClose={() => openPanel(null)}
        />
      )}
      {panel === 'stores' && (
        <StoresPanel
          readOnly={viewer}
          onClose={() => openPanel(null)}
          onChanged={() => void op.refresh()}
        />
      )}
      {panel === 'access' && (
        <AccessPanel
          readOnly={viewer}
          tick={op.tick}
          onClose={() => openPanel(null)}
          onCourier={(id) => {
            openPanel(null);
            select({ kind: 'courier', id });
          }}
        />
      )}
      {panel === 'integrations' && (
        <IntegrationsPanel admin={op.session?.role === 'admin'} onClose={() => openPanel(null)} />
      )}
      {panel === 'team' && (
        <TeamPanel admin={op.session?.role === 'admin'} onClose={() => openPanel(null)} />
      )}
      {panel === 'settings' && (
        <SettingsPanel admin={op.session?.role === 'admin'} onClose={() => openPanel(null)} />
      )}

      {panel === 'risk' && (
        <RiskPanel
          admin={op.session?.role === 'admin'}
          readOnly={viewer}
          layerOn={risk.on}
          onLayer={risk.setOn}
          drawing={drawing}
          onDrawing={setDrawing}
          tick={op.tick}
          onShow={show}
          onClose={() => openPanel(null)}
          onChanged={() => void op.refresh()}
        />
      )}

      {data && !viewer && !selection && !panel && !replay && !follow && !solo && (
        <Checklist
          tick={op.tick}
          paired={couriers.some((c) => c.state === 'active')}
          planned={op.plans.length > 0}
          onPlace={() => openPanel('stores')}
          onCourier={() => setModal('courier')}
          onPlan={() => openPanel('planner')}
        />
      )}

      {labels && (
        <LabelModal selection={labels} canEdit={!viewer} onClose={() => setLabels(null)} />
      )}

      {replay && (
        <ReplayBar
          replay={replay}
          at={replayAt}
          onTime={setReplayAt}
          onClose={() => setReplay(null)}
        />
      )}

      {alertsOpen && data && (
        <AlertsPanel
          alerts={op.alerts}
          data={data}
          proposals={op.proposals}
          readOnly={viewer}
          onOrder={(id) => select({ kind: 'order', id })}
          onPlanner={() => openPanel('planner')}
          onShow={(point, name) => {
            setAlertsOpen(false);
            show(point, name);
          }}
          onChanged={() => void op.refresh()}
        />
      )}

      {palette && (
        <Palette
          actions={actions}
          recent={recent}
          onOrder={(id) => select({ kind: 'order', id })}
          onCourier={(id) => select({ kind: 'courier', id })}
          onStore={(store) => {
            select(null);
            openPanel(null);
            setFocus({
              point: { lat: store.lat, lng: store.lng },
              name: store.name,
              key: Date.now(),
            });
          }}
          onClose={() => setPalette(false)}
        />
      )}
      {modal === 'new' && data && (
        <NewDelivery
          stores={data.stores}
          onClose={() => setModal(null)}
          onCreated={() => void op.refresh()}
        />
      )}
      {modal === 'import' && (
        <ImportOrders onClose={() => setModal(null)} onImported={() => void op.refresh()} />
      )}
      {modal === 'courier' && (
        <NewCourier
          onClose={() => setModal(null)}
          onCreated={async (id) => {
            setModal(null);
            await op.refresh();
            select({ kind: 'courier', id });
          }}
        />
      )}
      <span className="sr-only" data-testid="ready">
        {data ? 'ready' : 'loading'}
      </span>
    </main>
  );
}
