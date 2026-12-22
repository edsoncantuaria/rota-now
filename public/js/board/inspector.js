/* The order panel (right column): customer, route, courier, progress, direct contact. */
import { clock, formatPhone, t } from '../i18n.js';
import { pinIcon } from '../map.js';
import { chargeHtml, chargeable } from './payments.js';
import { avatarHtml, esc, icon, initInfos, menu } from '../ui.js';
import { statusHtml } from './list.js';
import { S, ago, current } from './state.js';

const $ = (s) => document.querySelector(s);
const STEPS = ['received', 'assigned', 'picked', 'enroute', 'delivered'];
const STAGE = { pending: 0, assigned: 1, picked_up: 3, delivered: 5, canceled: 0 };

const telLink = (phone, label) =>
  `<a class="btn btn--pequeno btn--tel" href="tel:+55${esc(phone)}">${icon('telefone')}${esc(label)}</a>`;

function stepTimes(o) {
  const d = S.detail?.id === o.id ? S.detail : null;
  const delivered = o.status === 'delivered';
  return [
    o.createdAt,
    o.assignedAt,
    o.pickedUpAt,
    o.pickedUpAt ? (d?.enRouteAt ?? o.pickedUpAt) : null,
    delivered ? o.deliveredAt : o.dueAt,
  ];
}

function stepsHtml(o) {
  const stage = STAGE[o.storedStatus];
  const times = stepTimes(o);
  return STEPS.map((key, i) => {
    const cls =
      o.storedStatus === 'canceled' ? '' : i < stage ? 'feito' : i === stage ? 'atual' : '';
    const reached = i <= stage && times[i];
    const when = reached
      ? clock(times[i])
      : i === 4 && o.storedStatus !== 'canceled'
        ? t('order.expected', { time: clock(times[4]) })
        : '';
    return `<li class="${cls}"><i></i><span>${t(`step.${key}`)}</span><span class="num micro">${when}</span></li>`;
  }).join('');
}

function issueHtml(o) {
  const events = S.detail?.id === o.id ? S.detail.events : [];
  const last = [...events].reverse().find((e) => e.type === 'issue' || e.type === 'locked');
  if (!last || o.storedStatus === 'delivered' || o.storedStatus === 'canceled') return '';
  const what = last.type === 'locked' ? t('issue.locked') : t(`issue.${last.detail}`);
  return `<div class="aviso ocorrencia" role="status">${icon('alerta')}<span><b>${t('issue.title')}</b> ${esc(what)} · <span class="num">${clock(last.at)}</span></span></div>`;
}

function courierCard(o) {
  const c = o.courier;
  if (!c)
    return `<div class="aviso aviso--neutro">${icon('pessoa')}<span>${t('order.noCourierAssigned')}</span></div>`;
  const ping = c.lastSeenAt
    ? `<span data-ping="${c.lastSeenAt}">${icon('sinal')}${esc(ago(c.lastSeenAt))}</span>`
    : `<span>${icon('sinal')}${t('team.noSignal')}</span>`;
  const battery = c.battery !== null ? `<span>${icon('bateria')}${c.battery}%</span>` : '';
  return `<div class="entregador-card">${avatarHtml(c)}
    <div><b>${esc(c.name)}</b><div class="meta"><span>${t(`vehicle.${c.vehicle}`)}</span>${battery}${ping}</div></div>
    <div class="contato"><span class="num micro">${esc(formatPhone(c.phone))}</span>${telLink(c.phone, t('order.callCourier'))}</div></div>`;
}

function footerHtml(o) {
  const charge = chargeable(o)
    ? `<button class="btn" type="button" data-acao="charge">${t('pay.chargeButton')}</button>`
    : '';
  if (o.storedStatus === 'pending')
    return `<button class="btn btn--acao" type="button" data-acao="assign">${t('order.assign')}</button>${charge}`;
  if (o.storedStatus === 'delivered')
    return `<a class="btn" href="historico.html?id=${o.id}">${t('order.viewReceipt')}</a>${charge}`;
  if (o.storedStatus === 'canceled') return charge;
  return `<button class="btn" type="button" data-acao="reassign">${t('order.reassign')}</button>${charge}`;
}

export function renderInspector() {
  const o = current();
  const box = $('#inspetor');
  if (!o) {
    box.innerHTML = '';
    box.hidden = true;
    return;
  }
  box.hidden = false;
  const done = o.storedStatus === 'delivered' || o.storedStatus === 'canceled';
  const menuBtn = done
    ? ''
    : `<span class="menu-wrap"><button class="btn btn--icone" id="menu-ped" type="button" aria-label="${t('order.moreActions')}">${icon('menu')}</button></span>`;
  box.innerHTML = `<div class="inspetor__topo"><button class="btn btn--icone inspetor__voltar" type="button" id="voltar" aria-label="${t('order.backToQueue')}">${icon('voltar')}</button>
    <div class="t"><span class="rotulo num">${t('order.order')}</span><h2 class="num">${esc(o.label)}</h2></div>
    <div style="margin-left:auto;display:flex;gap:6px;align-items:center">${statusHtml(o)}${menuBtn}<button class="btn btn--icone folha-alca" id="alca-ins" type="button" aria-label="${t('board.toggleDetail')}">${icon('baixo')}</button></div></div>
    <div class="inspetor__corpo" tabindex="0" role="group" aria-label="${t('board.detail')}">
      <div class="bloco"><span class="rotulo">${t('order.customer')}</span><p class="bloco__valor">${esc(o.customer)}</p>
        <p class="bloco__sec">${esc(o.address)}${o.note ? `<br>${t('order.note')}: ${esc(o.note)}` : ''}</p>
        <div class="contato"><span class="num micro">${esc(formatPhone(o.customerPhone))}</span>${telLink(o.customerPhone, t('order.callCustomer'))}</div></div>
      <div class="bloco"><span class="rotulo">${t('order.route')}</span><div class="trajeto">
        <div class="linha">${pinIcon('store')}</div><p><b>${esc(o.store.name)}</b><span class="micro">${t('order.pickup')}</span></p>
        <div class="linha">${pinIcon('dest')}</div><p><b>${esc(o.regionName)}</b><span class="micro">${t('order.dropoff')}</span></p></div></div>
      <div class="bloco"><span class="rotulo">${t('order.courier')} <span class="info" data-info="${esc(t('order.courierInfo'))}" data-label="${esc(t('order.courierInfoLabel'))}" data-pos="esq"></span></span>${courierCard(o)}</div>
      <div class="bloco"><span class="rotulo">${t('order.progress')} <span class="info" data-info="${esc(t('order.progressInfo'))}" data-label="${esc(t('order.progressInfoLabel'))}" data-pos="esq"></span></span>
        <button class="btn btn--texto" type="button" data-andamento aria-expanded="false">${t('order.showProgress')}</button>
        <ol class="passos" hidden>${stepsHtml(o)}</ol>${issueHtml(o)}</div>
      ${chargeHtml(o)}</div>
    ${footerHtml(o) ? `<div class="inspetor__rodape">${footerHtml(o)}</div>` : ''}`;
  const andamento = box.querySelector('[data-andamento]');
  andamento?.addEventListener('click', () => {
    const lista = box.querySelector('.passos');
    lista.hidden = !lista.hidden;
    andamento.setAttribute('aria-expanded', String(!lista.hidden));
    andamento.textContent = t(lista.hidden ? 'order.showProgress' : 'order.hideProgress');
  });
  const more = $('#menu-ped');
  if (more) {
    menu(more, () => [
      ...(o.storedStatus === 'pending'
        ? []
        : [
            {
              label: t('order.reassign'),
              icon: 'pessoa',
              action: () =>
                document.dispatchEvent(new CustomEvent('rodek:act', { detail: 'reassign' })),
            },
          ]),
      '-',
      {
        label: t('order.cancel'),
        icon: 'fechar',
        danger: true,
        action: () => document.dispatchEvent(new CustomEvent('rodek:act', { detail: 'cancel' })),
      },
    ]);
  }
  initInfos(box);
}

/** Keeps "4 s ago" honest between refetches without re-rendering the panel. */
export function tickPing() {
  for (const node of document.querySelectorAll('[data-ping]')) {
    node.lastChild.textContent = ago(Number(node.dataset.ping));
  }
}
