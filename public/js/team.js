/* Team: couriers, consent, battery, last signal, invite codes, removal. */
import { ApiError, del, get, post } from './api.js';
import { loadCity, mapAria } from './city.js';
import { createDropdown } from './dropdown.js';
import { bbox } from './geo.js';
import { apiMessage, fieldError, normalizePhone, showServerErrors, validPhone } from './forms.js';
import { clock, formatPhone, norm, shortDay, t } from './i18n.js';
import { connectLive } from './live.js';
import { createListDetail, detailHeader, emptyHtml, skeletonRows } from './list-detail.js';
import { createMap } from './live-map.js';
import { photoField, uploadPhoto } from './photo.js';
import { avatarHtml, boot, confirmDialog, esc, icon, menu, modal, toast } from './ui.js';

const $ = (s) => document.querySelector(s);
const CITY_CENTER = [
  [400, 80],
  [1210, 730],
];
let city;
let map;
let ctl;
let couriers = [];
let orders = [];
let q = '';

const activeOrder = (id) =>
  orders.find(
    (o) =>
      o.courier?.id === id && (o.storedStatus === 'picked_up' || o.storedStatus === 'assigned'),
  );
const find = (id) => couriers.find((c) => c.id === id);
const stateOf = (c) => (c.state === 'invited' ? 'invited' : c.sharing ? 'on' : 'paused');

function stateHtml(c) {
  const s = stateOf(c);
  const cls = s === 'on' ? 'caminho' : 'sem';
  return `<span class="status status--${cls}"><i></i>${t(`team.state.${s}`)}</span>`;
}

function renderList() {
  const rows = couriers.filter(
    (c) => !q || norm(`${c.name} ${t(`vehicle.${c.vehicle}`)}`).includes(norm(q)),
  );
  $('#lista').innerHTML = rows.length
    ? rows
        .map((c) => {
          const o = activeOrder(c.id);
          const right =
            c.battery !== null
              ? `${c.battery}%<small>${t('team.battery')}</small>`
              : `—<small>${t('team.battery')}</small>`;
          return `<li><button class="pedido" type="button" data-id="${c.id}" aria-current="${c.id === ctl.state.sel}">
            <span class="pedido__id">${avatarHtml(c, 'avatar--mini')}${stateHtml(c)}</span><span class="pedido__nome">${esc(c.name)}</span>
            <span class="pedido__rota">${t(`vehicle.${c.vehicle}`)} – ${o ? t('team.onOrder', { id: o.label }) : t('team.noOrder')}</span>
            <div class="pedido__eta">${right}</div></button></li>`;
        })
        .join('')
    : emptyHtml(q);
}

function consentBlock(c) {
  const when = c.consentedAt ? shortDay(c.consentedAt) : '';
  const text =
    c.state === 'invited'
      ? t('team.consent.pending')
      : c.sharing
        ? t('team.consent.on', { date: when })
        : t('team.consent.paused', { date: when });
  const cls = c.state === 'invited' ? '' : c.sharing ? 'aviso--ok' : '';
  return `<div class="aviso ${cls}">${icon(c.sharing && c.state !== 'invited' ? 'ok' : 'alerta')}<span>${text}</span></div>`;
}

function renderDetail() {
  const c = find(ctl.state.sel);
  const box = $('#inspetor');
  if (!c) return void (box.innerHTML = '');
  const o = activeOrder(c.id);
  box.innerHTML = `${detailHeader(t('order.courier'), c.name, `<span class="menu-wrap"><button class="btn btn--icone" id="menu-eq" type="button" aria-label="${t('team.moreActions')}">${icon('menu')}</button></span>`)}
    <div class="inspetor__corpo" tabindex="0" role="group" aria-label="${t('team.detail')}">
      <div class="entregador-card">${avatarHtml(c)}<div><b>${esc(c.name)}</b>
        <div class="meta"><span>${t(`vehicle.${c.vehicle}`)}</span><span class="num">${esc(formatPhone(c.phone))}</span></div><div style="margin-top:6px">${stateHtml(c)}</div></div></div>
      <div class="bloco" id="foto-bloco"></div>
      <div class="bloco"><span class="rotulo">${t('team.signal')}</span><dl class="dados"><div><dt>${t('team.battery')}</dt><dd class="num">${c.battery ?? '—'}${c.battery !== null ? '%' : ''}</dd></div>
        <div><dt>${t('team.lastSignal')}</dt><dd class="num" style="font-size:1rem">${c.lastSeenAt ? clock(c.lastSeenAt) : '—'}</dd></div>
        <div><dt>${t('team.pointsToday')}</dt><dd class="num">${c.pointsToday ?? 0}</dd></div></dl></div>
      <div class="bloco"><span class="rotulo">${t('team.consentTitle')} <span class="info" data-info="${esc(t('team.consentInfo'))}" data-label="${esc(t('team.consentInfoLabel'))}" data-pos="esq"></span></span>${consentBlock(c)}</div>
      <div class="bloco"><span class="rotulo">${t('team.currentOrder')}</span>${o ? `<p class="bloco__valor num">${esc(o.label)}</p><p class="bloco__sec">${esc(o.customer)}, ${esc(o.regionName)}</p><a class="btn btn--pequeno" style="justify-self:start;margin-top:6px" href="painel.html?id=${o.label}">${t('team.openInBoard')}</a>` : `<p class="bloco__sec">${t('team.noOrderNow')}</p>`}</div></div>`;
  $('#foto-bloco').append(
    photoField({
      courier: c,
      immediate: true,
      onSaved: () => load(c.id),
      onError: (e) => toast(apiMessage(e)),
    }).el,
  );
  menu($('#menu-eq'), [
    { label: t('team.newInvite'), icon: 'mais', action: () => reinvite(c) },
    '-',
    { label: t('team.remove'), icon: 'fechar', danger: true, action: () => remove(c) },
  ]);
}

function draw() {
  map.clear();
  for (const c of couriers) {
    const o = activeOrder(c.id);
    if (!o) continue;
    const pts = o.route.map(city.xy);
    const sel = c.id === ctl.state.sel;
    if (sel) map.route(o.id, pts, { active: true, progress: o.progress });
    const [x, y] = o.position ? city.xy(o.position) : pts[0];
    map.pin(`c-${c.id}`, 'courier', { x, y, letter: c.firstName[0], scale: sel ? 1.15 : 0.9 });
  }
}

const boxOf = (id) => {
  const o = activeOrder(id);
  if (!o) return bbox(CITY_CENTER, 0);
  return bbox([...o.route.map(city.xy), ...(o.position ? [city.xy(o.position)] : [])], 70);
};

function inviteModal(code, name) {
  modal({
    title: t('team.inviteReady', { name }),
    alert: true,
    body: `<p>${t('team.inviteBody')}</p><div class="convite"><code aria-label="${esc(code.split('').join(' '))}">${esc(code)}</code><a class="btn btn--pequeno" href="app.html" target="_blank" rel="noopener">${t('team.openApp')}</a></div>`,
    actions: [{ label: t('common.done'), primary: true }],
  });
}

function inviteForm() {
  const vehicle = createDropdown({
    label: t('team.vehicle'),
    options: [
      { value: 'bike', label: t('vehicle.bike') },
      { value: 'moto', label: t('vehicle.moto') },
    ],
  });
  const m = modal({
    title: t('team.inviteTitle'),
    body: `<p>${t('team.inviteIntro')}</p><form novalidate>
      <div class="campo"><label for="c-name">${t('team.name')}</label><input id="c-name" name="name" autocomplete="off"><span class="erro"></span></div>
      <div class="campo"><label for="c-phone">${t('team.phone')}</label><input id="c-phone" name="phone" type="tel" inputmode="tel" placeholder="(21) 99999-0000" autocomplete="off"><span class="erro"></span></div>
      <div id="vehicle-slot"></div><div id="photo-slot"></div></form>`,
    actions: [
      { label: t('common.cancel') },
      {
        label: t('team.generate'),
        primary: true,
        run: async (box) => {
          const name = box.querySelector('[name=name]');
          const phone = box.querySelector('[name=phone]');
          const ok = [
            fieldError(name, name.value.trim().length >= 3 ? '' : t('err.name')),
            fieldError(phone, validPhone(phone.value) ? '' : t('err.phone')),
          ];
          if (!ok.every(Boolean))
            return (box.querySelector('[aria-invalid="true"]').focus(), false);
          try {
            const res = await post('/api/couriers', {
              name: name.value.trim(),
              phone: normalizePhone(phone.value),
              vehicle: vehicle.value,
            });
            if (photo.pending) await uploadPhoto(res.id, photo.pending).catch(() => {});
            await load(res.id);
            inviteModal(res.invite, name.value.trim());
          } catch (error) {
            if (error instanceof ApiError && showServerErrors(box, error)) return false;
            toast(apiMessage(error));
            return false;
          }
        },
      },
    ],
  });
  m.el.querySelector('#vehicle-slot').append(vehicle.el);
  const photo = photoField({});
  m.el.querySelector('#photo-slot').append(photo.el);
}

async function reinvite(c) {
  try {
    const { invite } = await post(`/api/couriers/${c.id}/invite`);
    await load(c.id);
    inviteModal(invite, c.name);
  } catch (error) {
    toast(apiMessage(error));
  }
}

function remove(c) {
  confirmDialog({
    title: t('team.removeTitle', { name: c.firstName }),
    text: t('team.removeText', { name: c.firstName }),
    cancel: t('team.keep'),
    confirm: t('team.removeConfirm'),
    run: async () => {
      try {
        await del(`/api/couriers/${c.id}`);
        ctl.state.sel = null;
        await load();
        toast(t('team.removed', { name: c.firstName }));
      } catch (error) {
        toast(apiMessage(error));
      }
    },
  });
}

async function load(select) {
  const [list, board] = await Promise.all([get('/api/couriers'), get('/api/orders')]);
  couriers = list.couriers;
  orders = board.orders;
  const next = select ?? (find(ctl.state.sel) ? ctl.state.sel : (couriers[0]?.id ?? null));
  ctl.state.sel = next;
  renderList();
  renderDetail();
  draw();
  ctl.frame();
}

async function start() {
  boot();
  city = await loadCity();
  map = createMap($('#mapa'), city, mapAria(city));
  $('#lista').innerHTML = skeletonRows();
  ctl = createListDetail({
    map,
    box: boxOf,
    onSelect: () => {
      renderList();
      renderDetail();
      draw();
    },
    onClear: () => {
      q = '';
      $('#q').value = '';
      renderList();
    },
  });
  $('#q').addEventListener('input', (e) => {
    q = e.target.value.trim();
    renderList();
  });
  $('#convidar').disabled = false;
  $('#convidar').addEventListener('click', inviteForm);
  await load();
  connectLive({
    onEvent: (ev) => ev.type !== 'position' && ev.type !== 'hello' && load(),
    onState: () => {},
  });
  setInterval(load, 15000);
}

document.addEventListener('DOMContentLoaded', () => start().catch((e) => toast(e.message)));
