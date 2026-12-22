/* The queue (left column): filters, search, rows. */
import { clock, t } from '../i18n.js';
import { esc } from '../ui.js';
import { S, counts, isActive, nowMs, statusClass, statusLabel, visible } from './state.js';

const $ = (s) => document.querySelector(s);
const FILTERS = [
  ['ativos', 'filter.active'],
  ['sem', 'filter.pending'],
  ['rota', 'filter.route'],
  ['atraso', 'filter.late'],
];

export const statusHtml = (o) =>
  `<span class="status status--${statusClass(o.status)}"><i></i>${esc(statusLabel(o.status))}</span>`;

function etaHtml(o) {
  if (o.status === 'late')
    return `<div class="pedido__eta atraso">+${o.lateMin} min<small>${t('order.lateBy')}</small></div>`;
  if (isActive(o) && o.etaMin !== null) {
    return `<div class="pedido__eta">${o.etaMin} min<small>${t('order.expected', { time: clock(nowMs() + o.etaMin * 60000) })}</small></div>`;
  }
  if (o.status === 'delivered')
    return `<div class="pedido__eta" style="color:var(--ok)">${clock(o.deliveredAt)}<small>${t('order.delivered')}</small></div>`;
  if (o.status === 'canceled')
    return `<div class="pedido__eta" style="color:var(--sinal)">—<small>${t('order.canceled')}</small></div>`;
  return `<div class="pedido__eta">—<small>${t('order.waiting')}</small></div>`;
}

export function renderQueue(newId) {
  const c = counts();
  $('#abas').innerHTML = FILTERS.map(
    ([key, label]) =>
      `<button type="button" data-f="${key}" data-tip="${esc(t(label))}"${key === 'atraso' && c.atraso > 0 ? ' class="aba--atraso"' : ''} aria-pressed="${S.filter === key}">${t(label)}${key === 'atraso' && c.atraso > 0 ? `<span class="ponto" aria-hidden="true"></span>` : ''}</button>`,
  ).join('');
  const rows = visible();
  const ul = $('#lista');
  if (!rows.length) {
    const cta =
      !S.q && S.filter === 'ativos'
        ? `<button class="btn btn--acao btn--pequeno" type="button" data-novo>${t('board.newFirstOrder')}</button>`
        : `<button class="btn btn--pequeno" type="button" data-limpar>${t('list.clear')}</button>`;
    ul.innerHTML = `<li class="vazio"><h2 class="h3">${t('list.noneTitle')}</h2><p>${S.q ? t('list.noneSearch', { q: esc(S.q) }) : t('list.noneFilter')}</p>${cta}</li>`;
    return;
  }
  ul.innerHTML = rows
    .map((o) => {
      const who = o.courier ? o.courier.firstName : t('order.noCourier');
      return `<li><button class="pedido${o.status === 'late' ? ' pedido--atraso' : ''}${o.id === newId ? ' entra' : ''}" type="button" data-id="${o.id}" aria-current="${o.id === S.sel}">
        <span class="pedido__id num">${esc(o.label)}${statusHtml(o)}</span>
        <span class="pedido__nome">${esc(o.customer)}</span>
        <span class="pedido__rota">${esc(o.store.name)} → ${esc(o.regionName)}, ${esc(who)}</span>${etaHtml(o)}</button></li>`;
    })
    .join('');
}

export function skeleton() {
  $('#lista').innerHTML =
    `<li class="esqueleto" aria-label="${t('list.loading')}"><i></i><i></i><i></i></li>`.repeat(3);
}
