/* History of delivered orders: filters, receipt, print, CSV. */
import { get } from './api.js';
import { loadCity, mapAria } from './city.js';
import { createDropdown } from './dropdown.js';
import { bbox } from './geo.js';
import { clock, formatPhone, km, longDay, money, shortDay, t } from './i18n.js';
import { createListDetail, detailHeader, emptyHtml, skeletonRows } from './list-detail.js';
import { createMap } from './live-map.js';
import { pinIcon } from './pins.js';
import { avatarHtml, boot, esc, icon, toast } from './ui.js';

const $ = (s) => document.querySelector(s);
const PERIODS = ['today', 'yesterday', '7d', 'all'];
const query = { period: 'today', courierId: '', q: '' };
let city;
let map;
let items = [];
let ctl;
let detail = null;
let charge = null;

const qs = () => new URLSearchParams(Object.entries(query).filter(([, v]) => v)).toString();
const xy = (o) => ({ route: o.route.map(city.xy), dest: city.xy(o.dest), store: city.xy(o.store) });

const METHOD_KEY = { pix: 'pay.method.pix', card: 'pay.method.card' };

const paymentLine = (p) => {
  const method = t(METHOD_KEY[p.method] ?? 'pay.method.unknown');
  const parts = p.installments > 1 ? `${method} ${p.installments}x` : method;
  return `<p class="micro num">${esc(parts)} · ${esc(money(p.amountCents, p.currency))} · ${esc(t(`pay.status.${p.status}`))} · ${clock(p.createdAt)}</p>`;
};

const chargeHtml = () =>
  charge?.feeCents > 0
    ? `<div class="bloco"><span class="rotulo">${t('pay.label')}</span><dl class="dados">
        <div><dt>${t('pay.feeLabel')}</dt><dd class="num">${money(charge.feeCents)}</dd></div>
        <div><dt>${t('pay.paidLabel')}</dt><dd class="num">${money(charge.paidCents)}</dd></div></dl>
        ${charge.payments.map(paymentLine).join('')}</div>`
    : '';

function renderList() {
  const avg = items.length
    ? Math.round(items.reduce((sum, o) => sum + o.durationMin, 0) / items.length)
    : 0;
  $('#media').textContent = items.length
    ? t('history.average', { n: avg, period: t(`period.${query.period}`).toLowerCase() })
    : '';
  $('#lista').innerHTML = items.length
    ? items
        .map(
          (
            o,
          ) => `<li><button class="pedido" type="button" data-id="${o.id}" aria-current="${o.id === ctl.state.sel}">
          <span class="pedido__id num">${esc(o.label)}<span class="status status--ok"><i></i>${t('status.delivered')}</span></span>
          <span class="pedido__nome">${esc(o.customer)}</span>
          <span class="pedido__rota">${esc(o.store.name)} → ${esc(o.regionName)}, ${esc(o.courier?.firstName ?? '')}</span>
          <div class="pedido__eta">${clock(o.deliveredAt)}<small>${shortDay(o.deliveredAt)} – ${o.durationMin} min</small></div></button></li>`,
        )
        .join('')
    : emptyHtml(query.q);
}

function timeline(o) {
  const rows = [
    ['received', o.createdAt],
    ['assigned', o.assignedAt],
    ['picked', o.pickedUpAt],
    ['enroute', detail.enRouteAt],
    ['delivered', o.deliveredAt],
  ].filter(([, at]) => at);
  return `<ol class="passos">${rows.map(([k, at]) => `<li class="feito"><i></i><span>${t(`step.${k}`)}</span><span class="num micro">${clock(at)}</span></li>`).join('')}</ol>`;
}

function renderDetail() {
  const box = $('#inspetor');
  const o = detail;
  if (!o) return void (box.innerHTML = '');
  const receiver = o.receivedBy
    ? `<div class="recebedor"><span class="micro">${t('receipt.receivedBy')}</span><b>${esc(o.receivedBy)}</b></div>`
    : `<div class="recebedor"><span class="micro">${t('receipt.receivedBy')}</span><b>${t('receipt.noReceiver')}</b></div>`;
  const note = o.note
    ? `<div class="recebedor"><span class="micro">${t('receipt.orderNote')}</span><b>${esc(o.note)}</b></div>`
    : '';
  box.innerHTML = `${detailHeader(t('history.receipt'), o.label, `<span class="status status--ok"><i></i>${t('status.delivered')}</span>`)}
    <div class="inspetor__corpo" tabindex="0" role="group" aria-label="${t('history.receipt')}">
      <div class="bloco"><span class="rotulo">${t('receipt.deliveredAt')}</span><p class="comprovante-hora num">${clock(o.deliveredAt)}</p><p class="bloco__sec">${longDay(o.deliveredAt)}</p></div>
      <div class="bloco"><span class="rotulo">${t('order.customer')}</span><p class="bloco__valor">${esc(o.customer)}</p><p class="bloco__sec">${esc(o.address)}, ${esc(o.regionName)}</p>
        <p class="micro num">${esc(formatPhone(o.customerPhone))}</p></div>
      <div class="bloco"><span class="rotulo">${t('order.route')}</span><div class="trajeto">
        <div class="linha">${pinIcon('store')}</div><p><b>${esc(o.store.name)}</b><span class="micro">${t('order.pickup')}</span></p>
        <div class="linha">${pinIcon('dest')}</div><p><b>${esc(o.regionName)}</b><span class="micro">${t('order.dropoff')}</span></p></div></div>
      <div class="bloco"><span class="rotulo">${t('order.courier')}</span><div class="entregador-card">${avatarHtml(o.courier)}
        <div><b>${esc(o.courier?.name ?? '')}</b><div class="meta"><span>${t(`vehicle.${o.courier?.vehicle ?? 'bike'}`)}</span></div></div></div></div>
      <div class="bloco"><span class="rotulo">${t('receipt.progress')}</span>${timeline(o)}</div>
      <div class="bloco"><span class="rotulo">${t('receipt.deliveryLabel')}</span>${receiver}${note}</div>
      <div class="bloco"><span class="rotulo">${t('receipt.numbers')}</span><dl class="dados"><div><dt>${t('receipt.duration')}</dt><dd class="num">${o.durationMin} min</dd></div>
        <div><dt>${t('receipt.distance')}</dt><dd class="num">${o.distanceM === null ? '—' : `${km(o.distanceM)} km`}</dd></div>
        <div><dt>${t('receipt.code')} <span class="info" data-info="${esc(t('receipt.codeInfo'))}" data-label="${esc(t('receipt.codeInfoLabel'))}" data-pos="dir"></span></dt><dd class="num">${icon('ok')}</dd></div></dl></div>
      ${chargeHtml()}
      <div class="aviso aviso--neutro">${icon('cadeado')}<span>${t('receipt.retention')}</span></div></div>
    <div class="inspetor__rodape"><button class="btn" type="button" id="imprimir">${icon('imprimir')}${t('receipt.print')}</button><button class="btn btn--acao" type="button" id="copiar">${icon('copiar')}${t('receipt.copy')}</button></div>`;
  $('#imprimir').addEventListener('click', () => window.print());
  $('#copiar').addEventListener('click', async () => {
    const link = `${location.origin}/historico.html?id=${o.id}`;
    try {
      await navigator.clipboard.writeText(link);
      toast(t('receipt.copied', { id: o.label }));
    } catch {
      toast(t('receipt.copyFailed'));
    }
  });
}

function draw() {
  map.clear();
  if (!detail) return;
  const g = xy(detail);
  map.route(detail.id, g.route, { active: true, progress: 1 });
  map.pin('l', 'store', { x: g.store[0], y: g.store[1] });
  map.pin('d', 'dest', { x: g.dest[0], y: g.dest[1], scale: 1.1 });
}

async function load() {
  $('#lista').innerHTML = skeletonRows();
  ({ items } = await get(`/api/orders/history?${qs()}`));
  if (!items.some((o) => o.id === ctl.state.sel)) {
    ctl.state.sel = items[0]?.id ?? null;
    detail = null;
    if (ctl.state.sel) await ctl.select(ctl.state.sel, false);
  }
  renderList();
  if (!ctl.state.sel) {
    renderDetail();
    draw();
  }
}

async function start() {
  boot();
  city = await loadCity();
  map = createMap($('#mapa'), city, mapAria(city));
  ctl = createListDetail({
    map,
    box: (id) => {
      const o = items.find((x) => x.id === id);
      return o ? bbox(o.route.map(city.xy), 70) : null;
    },
    onSelect: async (id) => {
      ({ order: detail } = await get(`/api/orders/${id}`));
      charge = await get(`/api/payments/orders/${id}`).catch(() => null);
      renderList();
      renderDetail();
      draw();
    },
    onClear: () => {
      Object.assign(query, { q: '', courierId: '', period: 'today' });
      location.reload();
    },
  });
  const { couriers } = await get('/api/orders');
  const wantedId = new URLSearchParams(location.search).get('id');
  const period = createDropdown({
    label: t('history.periodLabel'),
    hideLabel: true,
    options: PERIODS.map((p) => ({ value: p, label: t(`period.${p}`) })),
    onChange: (v) => ((query.period = v), load()),
  });
  const who = createDropdown({
    label: t('history.courierLabel'),
    hideLabel: true,
    options: [
      { value: '', label: t('history.allTeam') },
      ...couriers.map((c) => ({ value: c.id, label: c.name })),
    ],
    onChange: (v) => ((query.courierId = v), load()),
  });
  $('#filtros').append(period.el, who.el);
  $('#q').addEventListener('input', (e) => {
    query.q = e.target.value.trim();
    clearTimeout(start.timer);
    start.timer = setTimeout(load, 250);
  });
  $('#exportar').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = `/api/orders/history.csv?${qs()}`;
    a.download = 'rodek-history.csv';
    a.click();
    toast(t('history.exported'));
  });
  if (wantedId) {
    const { order } = await get(`/api/orders/${wantedId}`).catch(() => ({ order: null }));
    if (order?.deliveredAt) {
      query.period = 'all';
      period.value = 'all';
      ctl.state.sel = order.id;
    }
  }
  await load();
  if (ctl.state.sel) await ctl.select(ctl.state.sel, false);
}

document.addEventListener('DOMContentLoaded', () => start().catch((e) => toast(e.message)));
