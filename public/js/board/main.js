/* Dispatch board: loads the queue, listens to the live socket, wires the three panels and the map. */
import { get } from '../api.js';
import { loadCity, mapAria } from '../city.js';
import { LANGS, lang, setLang, t } from '../i18n.js';
import { connectLive } from '../live.js';
import { createMap } from '../live-map.js';
import { pinIcon } from '../pins.js';
import { boot, icon, menu, toast } from '../ui.js';
import { progressOf } from '../geo.js';
import { wireCollapse } from '../colapso.js';
import { accountItems } from './account.js';
import { assign, cancelOrder, newOrder } from './actions.js';
import { openCharge } from './payments.js';
import { renderInspector, tickPing } from './inspector.js';
import { renderQueue, skeleton } from './list.js';
import { S, canLive, current, isActive, prepare } from './state.js';
import {
  bindMap,
  drawMap,
  frame,
  play,
  renderReplay,
  stop,
  toLive,
  updatePositions,
} from './stage.js';

const $ = (s) => document.querySelector(s);
const small = () => window.matchMedia('(max-width: 1100px)').matches;
const HEARTBEAT_MS = 15000;
let live = null;
let refetchTimer = 0;

async function loadDetail() {
  const o = current();
  if (!o) return void (S.detail = null);
  const { order } = await get(`/api/orders/${o.id}`);
  S.detail = { ...order, trailXY: order.trail.map((p) => ({ ...S.city.xy(p), at: p.at })) };
}

function renderAll(newId) {
  renderQueue(newId);
  renderInspector();
  drawMap();
  renderReplay();
}

function resetPlayback() {
  const o = current();
  stop();
  S.mode = canLive(o) ? 'live' : 'replay';
  S.p = !o
    ? 0
    : o.storedStatus === 'delivered'
      ? 1
      : o.storedStatus === 'picked_up'
        ? o.progress
        : 0;
}

/** Fetches the queue; keeps the selection when it still exists. `fresh` re-evaluates the playback mode. */
async function refresh({ fresh = false, newId } = {}) {
  const data = await get('/api/orders');
  S.offset = data.now - Date.now();
  S.orders = data.orders.map(prepare);
  S.couriers = data.couriers;
  S.stores = data.stores;
  S.payments = data.payments ?? null;
  if (!current()) {
    const wanted = new URLSearchParams(location.search).get('id');
    S.sel =
      (S.orders.find((o) => o.label === wanted) ?? S.orders.find(isActive) ?? S.orders[0])?.id ??
      null;
    fresh = true;
  }
  await loadDetail();
  if (fresh) resetPlayback();
  else if (!S.playing && S.mode === 'live') S.p = current()?.progress ?? 0;
  renderAll(newId);
}

async function select(id, open) {
  S.sel = id;
  await loadDetail();
  resetPlayback();
  if (open && small()) {
    document.body.dataset.vista = 'detalhe';
    document.body.dataset.folha = 'alta';
  }
  renderAll();
  if (open && small()) $('#voltar')?.focus();
}

function applyPosition(ev) {
  const point = { lat: ev.lat, lng: ev.lng };
  const courier = S.couriers.find((c) => c.id === ev.courierId);
  if (courier)
    Object.assign(courier, {
      lastSeenAt: ev.at,
      position: { ...point, at: ev.at },
      battery: ev.battery ?? courier.battery,
    });
  for (const o of S.orders) {
    if (o.courier?.id !== ev.courierId || !isActive(o)) continue;
    o.courier = { ...o.courier, lastSeenAt: ev.at, battery: ev.battery ?? o.courier.battery };
    if (o.storedStatus !== 'picked_up') continue;
    o.position = { ...point, at: ev.at };
    o.posXY = S.city.xy(point);
    o.progress = progressOf(o.routeXY, o.posXY);
    if (o.id === S.sel && S.mode === 'live') S.p = o.progress;
  }
  updatePositions();
}

function onLiveEvent(ev) {
  if (ev.type === 'position') return applyPosition(ev);
  if (ev.type !== 'order' && ev.type !== 'courier') return;
  clearTimeout(refetchTimer);
  refetchTimer = setTimeout(() => refresh({ fresh: ev.orderId === S.sel }), 150);
}

function setConnection(state) {
  const was = S.conn;
  S.conn = state;
  const pill = $('#conexao');
  pill.dataset.estado = state;
  $('#conexao-txt').textContent = t(`conn.${state}`);
  $('#banner').hidden = state !== 'off';
  if (state === 'on' && was === 'off') refresh();
}

function toggleSheet() {
  document.body.dataset.folha = document.body.dataset.folha === 'alta' ? 'baixa' : 'alta';
  setTimeout(frame, 30);
}

function legend() {
  const items = [
    [pinIcon('courier', t('legend.courierLetter')), t('legend.courier')],
    [pinIcon('store'), t('legend.pickup')],
    [pinIcon('dest'), t('legend.dropoff')],
  ];
  const source = S.city?.tiles?.url ? S.city.tiles.attribution : t('legend.city');
  $('#legenda').innerHTML =
    items.map(([svg, label]) => `<li>${svg}${label}</li>`).join('') +
    `<li class="micro">${source}</li>`;
}

function wireChrome() {
  $('#ico-busca').innerHTML = icon('busca');
  $('#z-mais').innerHTML = icon('zoommais');
  $('#z-menos').innerHTML = icon('zoommenos');
  $('#z-foco').innerHTML = icon('alvo');
  $('#legenda-btn').innerHTML = icon('info');
  $('#banner-ico').innerHTML = icon('semsinal');
  $('#alca-fila').innerHTML = icon('baixo');
  $('#menu-conta').innerHTML = icon('menu');
  wireCollapse(
    $('#colapsa-fila'),
    { fechar: t('board.collapse'), abrir: t('board.expand') },
    frame,
  );
  legend();
  menu($('#menu-conta'), () => [
    ...LANGS.map(([code, name]) => ({
      label: name,
      icon: code === lang ? 'ok' : 'mundo',
      action: () => setLang(code),
    })),
    '-',
    ...accountItems(),
  ]);
}

function wireQueue() {
  $('#novo').disabled = false;
  $('#novo').addEventListener('click', () =>
    newOrder((id) => refresh({ fresh: true, newId: id }).then(() => select(id, false))),
  );
  $('#lista').addEventListener('click', (e) => {
    if (e.target.closest('[data-novo]')) return $('#novo').click();
    if (e.target.closest('[data-limpar]')) {
      Object.assign(S, { q: '', filter: 'ativos' });
      $('#q').value = '';
      return renderQueue();
    }
    const row = e.target.closest('.pedido');
    if (row) select(row.dataset.id, true);
  });
  $('#abas').addEventListener('click', (e) => {
    const b = e.target.closest('[data-f]');
    if (!b) return;
    S.filter = b.dataset.f;
    renderQueue();
  });
  $('#q').addEventListener('input', (e) => {
    S.q = e.target.value.trim();
    renderQueue();
  });
}

function wireSheets() {
  $('#inspetor').addEventListener('click', (e) => {
    if (e.target.closest('#voltar')) {
      document.body.dataset.vista = 'fila';
      document.body.dataset.folha = 'alta';
      frame();
    }
    if (e.target.closest('#alca-ins')) toggleSheet();
  });
  $('#alca-fila').addEventListener('click', toggleSheet);
}

function wireReplay() {
  $('#regua').addEventListener('input', (e) => {
    stop();
    S.mode = 'replay';
    S.p = e.target.value / 1000;
    updatePositions();
  });
  $('#play').addEventListener('click', () => (S.playing ? (stop(), renderReplay()) : play()));
  $('#m-vivo').addEventListener('click', toLive);
  $('#m-replay').addEventListener('click', () => {
    stop();
    S.mode = 'replay';
    updatePositions();
  });
  $('#vel').addEventListener('click', (e) => {
    const b = e.target.closest('[data-v]');
    if (!b) return;
    S.speed = Number(b.dataset.v);
    document
      .querySelectorAll('#vel button')
      .forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  });
}

function wireMap(map) {
  $('#z-mais').addEventListener('click', () => map.zoom(1.3));
  $('#z-menos').addEventListener('click', () => map.zoom(1 / 1.3));
  $('#z-foco').addEventListener('click', frame);
  $('#legenda-btn').addEventListener('click', () => {
    const open = $('#legenda').hidden;
    $('#legenda').hidden = !open;
    $('#legenda-btn').setAttribute('aria-expanded', String(open));
  });
  map.el.addEventListener('click', (e) => {
    const pin = e.target.closest('.pino');
    const id = pin?.dataset.id.replace(/^[a-z]-/, '');
    if (id && S.orders.some((o) => o.id === id)) select(id, true);
  });
}

function wireActions() {
  $('#reconectar').addEventListener('click', () => live.retry());
  window.addEventListener('resize', frame);
  document.addEventListener('rodek:act', (e) => {
    const done = (id) => refresh({ fresh: true }).then(() => (id ? select(id, false) : undefined));
    if (e.detail === 'assign' || e.detail === 'reassign')
      assign(done).catch((err) => toast(err.message));
    if (e.detail === 'cancel') cancelOrder(done);
    if (e.detail === 'charge') {
      const o = current();
      if (o) openCharge(o, () => refresh({ fresh: true }).then(() => select(o.id, false)));
    }
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-acao]');
    if (b) document.dispatchEvent(new CustomEvent('rodek:act', { detail: b.dataset.acao }));
  });
}

function wire(map) {
  wireChrome();
  wireQueue();
  wireSheets();
  wireReplay();
  wireMap(map);
  wireActions();
}

async function start() {
  boot();
  S.city = await loadCity();
  const map = createMap($('#mapa'), S.city, mapAria(S.city));
  bindMap(map);
  skeleton();
  wire(map);
  setConnection('connecting');
  await refresh({ fresh: true });
  live = connectLive({ onEvent: onLiveEvent, onState: setConnection });
  setInterval(() => !S.playing && S.conn === 'on' && refresh(), HEARTBEAT_MS);
  setInterval(tickPing, 1000);
}

document.addEventListener('DOMContentLoaded', () => start().catch((e) => toast(e.message)));
