/* Courier app: enrolment with consent, one order at a time, code + hold to confirm, offline position queue. */
import { ApiError, get, post } from '../api.js';
import { loadCity, mapAria } from '../city.js';
import { apiMessage } from '../forms.js';
import { progressOf } from '../geo.js';
import { LANGS, lang, setLang, t } from '../i18n.js';
import { createMap } from '../live-map.js';
import { boot, confirmDialog, icon, initInfos, menu, toast } from '../ui.js';
import { createDelivery } from './delivery.js';
import { navigate } from './dialogs.js';
import { drawMap, eta } from './route-map.js';
import { clearToken, getToken, setToken } from './session.js';
import * as screens from './screens.js';
import { $, A, isOffline, order, xy } from './state.js';
import { flush, queued, startTracking, stopTracking } from './tracker.js';

const POLL_MS = 8000;
const delivery = createDelivery({ paint, refresh, act });

/* ---- chips and notices ---- */
function sharingState() {
  if (!A.me) return null;
  const o = order();
  if (!o || o.status !== 'picked_up') return 'off';
  if (!A.me.courier.sharing) return 'paused';
  return isOffline() ? 'offline' : 'on';
}

function renderChips() {
  const chip = $('#chip-share');
  const state = sharingState();
  chip.hidden = state === null;
  if (state === null) return;
  chip.dataset.estado = { on: 'on', paused: 'pausado', offline: 'semsinal', off: 'off' }[state];
  const text = t(`app.share.${state}`);
  chip.innerHTML = `${icon('alvo', 'gps')}<span>${text}</span><i class="chave" aria-hidden="true"></i>`;
  chip.disabled = state === 'off';
  chip.setAttribute('aria-checked', String(state === 'on' || state === 'offline'));
  chip.setAttribute(
    'aria-label',
    state === 'off' ? t('app.share.offLabel') : t('app.share.label', { state: text }),
  );
  const notice = $('#aviso');
  notice.hidden = state !== 'offline';
  if (state === 'offline')
    notice.innerHTML = `${icon('semsinal')}<span><b>${t('app.offlineTitle')}</b> ${t('app.offlineBody')}</span>`;
}

/* ---- sheet ---- */
function paint() {
  const o = order();
  const sheet = $('#folha');
  let view = A.view;
  let html;
  if (!A.me) view = 'enroll';
  else if (view === 'done') view = 'done';
  else if (!o) view = 'idle';
  else if (o.status === 'assigned') view = 'pickup';
  else view = A.arrived === o.id ? 'arrival' : 'route';
  A.view = view;
  const ctx = {
    me: A.me,
    order: o,
    count: A.me?.orders.length ?? 0,
    digits: A.digits,
    attemptsLeft: o ? Math.min(A.left, o.attemptsLeft) : 3,
    wrong: A.wrong,
    result: A.result,
    error: A.error,
    queuedCount: queued(),
    paused: A.me && !A.me.courier.sharing,
    offline: isOffline(),
  };
  html = {
    enroll: screens.enroll,
    idle: screens.idle,
    pickup: screens.pickup,
    route: (c) => screens.route({ ...c, eta: eta(o) }),
    arrival: screens.arrival,
    done: screens.done,
  }[view](ctx);
  sheet.innerHTML = html;
  sheet.dataset.baixa = String(A.collapsed);
  initInfos(sheet);
  bindScreen(view);
  renderChips();
  syncTracking();
  drawMap();
}

function syncTracking() {
  const o = order();
  const active = A.me && o?.status === 'picked_up' && A.me.courier.sharing;
  if (!active) return stopTracking();
  startTracking({
    route: o.route,
    changed: (fix) => {
      if (fix) A.pos = { lat: fix.lat, lng: fix.lng };
      renderChips();
      updateEta();
    },
  });
}

function updateEta() {
  const o = order();
  if (A.view !== 'route' || !o) return;
  const e = eta(o);
  const cells = document.querySelectorAll('#folha .linha-dados dd');
  if (cells.length === 3) [cells[0].textContent, cells[2].textContent] = [`${e.minutes} min`, e.at];
  const here = xy(A.pos ?? o.route[0]);
  A.map.move('eu', here[0], here[1]);
  A.map.trail(o.id, progressOf(o.route.map(xy), here));
}

/* ---- data ---- */
async function refresh() {
  const token = getToken();
  if (!token) return void ((A.me = null), paint());
  try {
    A.me = await get('/api/courier/me', { token });
    A.pos ??= A.me.courier.position;
    if (A.view === 'done' && !A.result) A.view = 'idle';
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      clearToken();
      A.me = null;
    } else if (!(error instanceof ApiError && error.code === 'network')) throw error;
  }
  paint();
}

/* ---- screens: behaviour ---- */
function bindScreen(view) {
  $('#alca')?.addEventListener('click', toggleSheet);
  if (view === 'enroll') bindEnroll();
  if (view === 'idle') $('#refresh').addEventListener('click', refresh);
  if (view === 'pickup') {
    $('#nav').addEventListener('click', navigate);
    $('#picked').addEventListener('click', () => act(`/api/courier/orders/${order().id}/pickup`));
  }
  if (view === 'route') {
    $('#nav').addEventListener('click', navigate);
    $('#arrived').addEventListener(
      'click',
      () => (
        (A.arrived = order().id),
        (A.digits = ''),
        (A.wrong = false),
        (A.left = order().attemptsLeft),
        paint()
      ),
    );
  }
  if (view === 'arrival') delivery.bindArrival();
  if (view === 'done')
    $('#next').addEventListener('click', () => ((A.view = 'idle'), (A.result = null), refresh()));
}

async function act(path, body = {}) {
  try {
    await post(path, body, { token: getToken() });
    await refresh();
  } catch (error) {
    toast(apiMessage(error));
  }
}

function bindEnroll() {
  const form = $('#enroll');
  const consent = $('#consent');
  const sync = () =>
    ($('#start').disabled = !consent.checked || $('#invite').value.trim().length !== 8);
  consent.addEventListener('change', sync);
  $('#invite').addEventListener('input', sync);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await post(
        '/api/courier/enroll',
        { invite: $('#invite').value.trim(), consent: true, consentVersion: '1' },
        { redirect: false },
      );
      setToken(res.token);
      A.error = '';
      await refresh();
    } catch (error) {
      A.error =
        error instanceof ApiError && error.code === 'invalid_invite'
          ? t('app.inviteInvalid')
          : apiMessage(error);
      $('#enroll-msg').innerHTML =
        `<div class="aviso">${icon('alerta')}<span>${A.error}</span></div>`;
    }
  });
}

function toggleSheet() {
  A.collapsed = !A.collapsed;
  $('#folha').dataset.baixa = String(A.collapsed);
  drawMap();
}

function toggleSharing() {
  const paused = !A.me.courier.sharing;
  const apply = async (sharing) => {
    await act('/api/courier/sharing', { sharing });
    if (!sharing) toast(t('app.pausedToast'));
  };
  if (paused) return apply(true);
  confirmDialog({
    title: t('app.pauseTitle'),
    text: t('app.pauseText'),
    cancel: t('app.pauseKeep'),
    confirm: t('app.pauseConfirm'),
    run: () => apply(false),
  });
}

function leaveApp() {
  confirmDialog({
    title: t('app.leaveTitle'),
    text: t('app.leaveText'),
    cancel: t('common.back'),
    confirm: t('app.leaveConfirm'),
    run: async () => {
      await post('/api/courier/leave', {}, { token: getToken() }).catch(() => {});
      stopTracking();
      clearToken();
      A.me = null;
      A.view = 'enroll';
      paint();
    },
  });
}

async function start() {
  boot();
  A.city = await loadCity();
  A.map = createMap($('#mapa'), A.city, mapAria(A.city));
  $('#app-menu').innerHTML = icon('menu');
  menu($('#app-menu'), () => [
    ...LANGS.map(([code, name]) => ({
      label: name,
      icon: code === lang ? 'ok' : 'mundo',
      action: () => setLang(code),
    })),
    '-',
    ...(A.me ? [{ label: t('app.leave'), icon: 'sair', action: leaveApp }] : []),
  ]);
  $('#chip-share').addEventListener('click', toggleSharing);
  addEventListener('online', () => (flush().catch(() => {}), paint()));
  addEventListener('offline', paint);
  addEventListener('resize', drawMap);
  await refresh();
  setInterval(
    () => A.view !== 'arrival' && A.view !== 'done' && getToken() && refresh().catch(() => {}),
    POLL_MS,
  );
}

document.addEventListener('DOMContentLoaded', () => start().catch((e) => toast(e.message)));
