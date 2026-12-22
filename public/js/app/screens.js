/* HTML of each screen of the courier app (the bottom sheet). Pure: state in, markup out. */
import { formatPhone, km, t } from '../i18n.js';
import { esc, icon } from '../ui.js';

const handle = `<button class="folha__alca" id="alca" type="button" aria-label="${t('app.toggleSheet')}"><i></i></button>`;
const top = (label, status = '') =>
  `<div class="folha__sup"><span class="rotulo num">${label}</span>${status}</div>`;
const statusPill = (cls, key) => `<span class="status status--${cls}"><i></i>${t(key)}</span>`;
const stopLine = (order) => {
  const first = order.customer.split(' ');
  return `${esc(first[0])} ${esc(first[1]?.[0] ?? '')}.`.trim();
};

export function enroll({ error }) {
  return `${handle}<div class="folha__sup"><span class="rotulo">${t('app.beforeShift')}</span></div><h1>${t('app.consentTitle')}</h1>
    <ul class="regras"><li>${icon('pino')}<p><b>${t('app.rule1')}</b> ${t('app.rule1b')}</p></li>
    <li>${icon('olho')}<p><b>${t('app.rule2')}</b> ${t('app.rule2b')}</p></li>
    <li>${icon('cadeado')}<p><b>${t('app.rule3')}</b> ${t('app.rule3b')}</p></li></ul>
    <form id="enroll" novalidate class="folha-form">
      <div class="campo"><label for="invite">${t('app.inviteCode')}</label><input id="invite" name="invite" autocomplete="off" autocapitalize="characters" maxlength="8" inputmode="text" spellcheck="false"><span class="erro" id="invite-err"></span></div>
      <label class="check"><input type="checkbox" id="consent"><span>${t('app.consentCheck')} <span class="info" data-info="${esc(t('app.consentInfo'))}" data-label="${esc(t('app.consentInfoLabel'))}" data-pos="acima esq"></span></span></label>
      <div id="enroll-msg" role="alert">${error ? `<div class="aviso">${icon('alerta')}<span>${esc(error)}</span></div>` : ''}</div>
      <button class="btn btn--acao btn--grande" id="start" type="submit" disabled>${t('app.consentStart')}</button>
    </form>`;
}

export function idle({ me }) {
  const { deliveries, avgMinutes, distanceM } = me.stats;
  return `${handle}<div class="folha__sup"><span class="rotulo">${t('app.shiftActive')}</span></div><h1>${t('app.noOrderTitle')}</h1>
    <p class="lead" style="font-size:1rem">${t('app.noOrderBody')}</p>
    <dl class="linha-dados"><div><dt>${t('app.deliveriesToday')}</dt><dd class="num">${deliveries}</dd></div>
    <div><dt>${t('app.avgTime')}</dt><dd class="num">${avgMinutes === null ? '—' : `${avgMinutes} min`}</dd></div>
    <div><dt>${t('app.distanceToday')}</dt><dd class="num">${km(distanceM)} km</dd></div></dl>
    <button class="btn btn--grande" id="refresh" type="button">${t('app.checkOrders')}</button>`;
}

export function pickup({ order, count }) {
  return `${handle}${top(`${t('app.order')} ${esc(order.label)} – ${t('app.stop', { n: 1 })}${count > 1 ? ` · +${count - 1}` : ''}`, statusPill('coleta', 'app.statusPickup'))}
    <h1>${t('app.pickupAt', { store: esc(order.store.name) })}</h1>
    <p class="destino">${esc(order.customer)} – ${esc(order.address)}</p>
    <div class="aviso aviso--neutro">${icon('pino')}<span>${t('app.pickupNote')}</span></div>
    <div class="duplo"><button class="btn btn--grande" id="nav" type="button">${t('app.navigate')}</button><button class="btn btn--acao btn--grande" id="picked" type="button">${t('app.picked')}</button></div>`;
}

export function route({ order, eta, queuedCount, paused, offline }) {
  const notes = [
    paused
      ? `<div class="aviso aviso--neutro">${icon('cadeado')}<span>${t('app.pausedNote')}</span></div>`
      : '',
    offline
      ? `<div class="aviso">${icon('semsinal')}<span><b class="num">${t('app.queuedPoints', { n: queuedCount })}</b> ${t('app.queuedBody')}</span></div>`
      : '',
  ].join('');
  return `${handle}${top(`${t('app.order')} ${esc(order.label)} – ${t('app.stop', { n: 2 })}`, statusPill('caminho', 'app.statusRoute'))}
    <h1>${t('app.deliverTo', { name: stopLine(order) })}</h1><p class="destino">${esc(order.address)}</p>
    <dl class="linha-dados"><div><dt>${t('app.arrivesIn')}</dt><dd class="num">${eta.minutes === null ? '—' : `${eta.minutes} min`}</dd></div>
    <div><dt>${t('app.distance')}</dt><dd class="num">${eta.meters === null ? '—' : `${km(eta.meters)} km`}</dd></div>
    <div><dt>${t('app.expected')}</dt><dd class="num">${eta.at}</dd></div></dl>
    ${order.note ? `<p class="micro">${t('app.orderNote')}: ${esc(order.note)}</p>` : ''}${notes}
    <div class="duplo"><button class="btn btn--grande" id="nav" type="button">${t('app.navigate')}</button><button class="btn btn--acao btn--grande" id="arrived" type="button">${t('app.arrived')}</button></div>`;
}

export function arrival({ order, digits, attemptsLeft, wrong }) {
  const locked = attemptsLeft <= 0;
  const boxes = [0, 1, 2, 3]
    .map((i) => `<span class="${digits[i] ? 'preenchido' : ''}">${digits[i] ?? ''}</span>`)
    .join('');
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫']
    .map((k) =>
      k === ''
        ? '<span></span>'
        : `<button class="btn" type="button" data-t="${k}"${k === '⌫' ? ` aria-label="${t('app.erase')}"` : ''}>${k}</button>`,
    )
    .join('');
  const ready = digits.length === 4 && !locked;
  const message = locked
    ? `<div class="aviso">${icon('alerta')}<span><b>${t('app.lockedTitle')}</b> ${t('app.lockedBody')}</span></div>`
    : wrong
      ? `<div class="aviso">${icon('alerta')}<span>${t('app.wrongCode', { n: attemptsLeft })}</span></div>`
      : '';
  return `${handle}${top(`${t('app.order')} ${esc(order.label)}`, statusPill('caminho', 'app.statusDoor'))}
    <div class="cliente"><p class="cliente__nome">${esc(order.customer)}</p><p class="cliente__end">${esc(order.address)}</p>
      ${order.note ? `<p class="cliente__obs">${icon('alerta')}<span>${esc(order.note)}</span></p>` : ''}
      <div class="duplo duplo--igual"><a class="btn" id="call" href="tel:+55${esc(order.customerPhone)}" aria-label="${esc(t('app.callCustomer', { phone: formatPhone(order.customerPhone) }))}">${icon('telefone')}${t('app.call')}</a><button class="btn" id="nav" type="button" aria-haspopup="dialog">${icon('mapa')}${t('app.navigate')}</button><button class="btn" id="issue" type="button" aria-haspopup="dialog">${icon('alerta')}${t('app.problem')}</button></div></div>
    <h1>${t('app.askCode')} <span class="info" data-info="${esc(t('app.codeInfo'))}" data-label="${esc(t('app.codeInfoLabel'))}" data-pos="acima dir"></span></h1>
    <div class="cod" id="cod" role="group" aria-label="${esc(t('app.codeTyped', { digits: digits ? digits.split('').join(' ') : t('app.none') }))}">${boxes}</div>
    <div id="msg-cod" role="alert">${message}</div>
    ${
      locked
        ? ''
        : `<div class="teclado">${keys}</div>
    <div class="campo"><label for="received">${t('app.receivedBy')} <span class="micro">(${t('common.optional')})</span></label><input id="received" maxlength="60" autocomplete="off"></div>`
    }
    ${
      locked
        ? `<button class="btn btn--acao btn--grande" id="warn" type="button">${t('app.warnDispatch')}</button>`
        : `<button class="segurar" id="hold" type="button"${ready ? '' : ' disabled'}><i class="enche"></i>${icon('toque', 'toque')}<span class="rot">${t('app.holdToConfirm')}</span><span class="trilha" aria-hidden="true"><i></i></span></button>
    <p class="dica-segurar">${ready ? t('app.holdHint') : t('app.typeCode')}</p>`
    }`;
}

export function done({ result }) {
  return `${handle}<div class="folha__sup"><span class="selo-ok">${icon('ok')}${t('app.doneTitle')}</span><span class="micro num">${result.time}</span></div><h1>${t('app.thanks', { name: esc(result.courier) })}</h1>
    <dl class="recibo"><div><dt>${t('app.order')}</dt><dd class="num">${esc(result.label)}</dd></div><div><dt>${t('order.customer')}</dt><dd>${esc(result.customer)}</dd></div>
    <div><dt>${t('receipt.duration')}</dt><dd class="num">${result.minutes} min</dd></div>${result.receivedBy ? `<div><dt>${t('receipt.receivedBy')}</dt><dd>${esc(result.receivedBy)}</dd></div>` : ''}</dl>
    <p class="micro">${t('app.doneNote')}</p><button class="btn btn--acao btn--grande" id="next" type="button">${t('app.backHome')}</button>`;
}
