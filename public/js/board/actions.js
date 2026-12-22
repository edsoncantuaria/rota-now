/* Dispatcher actions: new order, assign / reassign, cancel. All confirmations are system modals. */
import { ApiError, get, post } from '../api.js';
import { addressSearch } from './address-search.js';
import { createDropdown } from '../dropdown.js';
import { apiMessage, fieldError, showServerErrors, validPhone, normalizePhone } from '../forms.js';
import { clock, km, t } from '../i18n.js';
import { avatarHtml, confirmDialog, esc, icon, modal, toast } from '../ui.js';
import { S, current } from './state.js';

const field = (id, label, extra = '', hint = '') =>
  `<div class="campo"><label for="${id}">${label}${hint ? ` <span class="micro">${hint}</span>` : ''}</label><input id="${id}" name="${id.replace('f-', '')}" autocomplete="off" ${extra}><span class="erro"></span></div>`;

export function newOrder(done) {
  const regions = createDropdown({
    label: t('order.region'),
    options: S.city.regions.map((r) => ({ value: r.id, label: r.name })),
  });
  const stores = createDropdown({
    label: t('order.storeLabel'),
    options: S.stores.map((s) => ({ value: s.id, label: s.name })),
  });
  let dest = null;
  const m = modal({
    title: t('order.newTitle'),
    body: `<p>${t('order.newIntro')}</p><form id="form-pedido" novalidate>
      ${field('f-customer', t('order.customerName'), 'required')}
      ${field('f-customerPhone', t('order.customerPhone'), 'type="tel" inputmode="tel" placeholder="(21) 99999-0000" required')}
      ${field('f-address', t('order.address'), `placeholder="${esc(t('order.addressHint'))}" required`)}
      ${field('f-busca-q', t('order.searchLabel'), 'autocomplete="off"')}
      <div class="grade2" id="selects"></div>
      ${field('f-note', t('order.noteLabel'), '', `(${t('common.optional')})`)}</form>`,
    actions: [
      { label: t('common.cancel') },
      {
        label: t('order.create'),
        primary: true,
        run: async (box) => {
          const q = (n) => box.querySelector(`[name="${n}"]`);
          const checks = [
            fieldError(
              q('customer'),
              q('customer').value.trim().length >= 3 ? '' : t('err.customer'),
            ),
            fieldError(
              q('customerPhone'),
              validPhone(q('customerPhone').value) ? '' : t('err.customerPhone'),
            ),
            fieldError(q('address'), q('address').value.trim().length >= 6 ? '' : t('err.address')),
          ];
          if (!checks.every(Boolean))
            return (box.querySelector('[aria-invalid="true"]').focus(), false);
          try {
            const res = await post('/api/orders', {
              customer: q('customer').value.trim(),
              customerPhone: normalizePhone(q('customerPhone').value),
              address: q('address').value.trim(),
              region: regions.value,
              storeId: stores.value,
              note: q('note').value.trim(),
              ...(dest ? { destLat: dest.lat, destLng: dest.lng } : {}),
            });
            await done(res.order.id);
            showCode(res.order.label, res.deliveryCode);
          } catch (error) {
            if (error instanceof ApiError && showServerErrors(box, error)) return false;
            toast(apiMessage(error));
            return false;
          }
        },
      },
    ],
  });
  m.el.querySelector('#selects').append(regions.el, stores.el);
  wireAddress(
    m.el,
    () => (dest = null),
    (picked) => (dest = picked),
  );
}

/** Wires the address search: picking a suggestion pins the destination; editing clears it. */
function wireAddress(box, onClear, onPick) {
  const address = box.querySelector('[name="address"]');
  const chip = document.createElement('span');
  chip.className = 'micro';
  chip.setAttribute('aria-live', 'polite');
  address.closest('.campo').appendChild(chip);
  let dest = null;
  const paint = () =>
    (chip.innerHTML = dest ? `${icon('ok')}<span>${esc(t('order.searchPicked'))}</span>` : '');
  addressSearch(box.querySelector('#f-busca-q'), (picked) => {
    dest = picked;
    address.value = picked.label;
    paint();
    onPick(picked);
  });
  address.addEventListener('input', () => {
    dest = null;
    paint();
    onClear();
  });
}

function showCode(label, code) {
  modal({
    title: t('order.codeTitle', { id: label }),
    alert: true,
    body: `<p>${t('order.codeBody')}</p><div class="convite"><code aria-label="${esc(code.split('').join(' '))}">${esc(code)}</code></div>`,
    actions: [{ label: t('common.done'), primary: true }],
  });
}

function candidateRow(c, first, selected) {
  const d = c.courier;
  const where =
    c.distanceM >= Number.MAX_SAFE_INTEGER
      ? t('assign.noPosition')
      : t('assign.distance', { km: km(c.distanceM) });
  const load = c.activeCount ? t('assign.load', { n: c.activeCount }) : t('assign.free');
  const chips = c.paused
    ? `<span class="ficha">${icon('cadeado')}${t('assign.paused', { time: d.sharingChangedAt ? clock(d.sharingChangedAt) : '' })}</span>`
    : `<span class="ficha">${t(`vehicle.${d.vehicle}`)}</span><span class="ficha">${where}</span><span class="ficha">${load}</span>${d.battery !== null ? `<span class="ficha">${icon('bateria')}${d.battery}%</span>` : ''}`;
  const late = c.lateMin
    ? `<span class="op__atraso">${icon('alerta')}${t('assign.late', { n: c.lateMin })}</span>`
    : '';
  const nearest =
    first && !c.paused && c.distanceM < Number.MAX_SAFE_INTEGER
      ? `<span class="op__perto">${t('assign.nearest')}</span>`
      : '';
  return `<button type="button" class="op" role="radio" aria-checked="${selected}" data-e="${d.id}"${c.paused ? ' disabled' : ''}>
    ${avatarHtml(d)}
    <span class="op__txt"><b>${esc(d.name)}${nearest}</b><span class="fichas">${chips}</span>${late}</span><i class="op__radio" aria-hidden="true"></i></button>`;
}

export async function assign(done) {
  const order = current();
  if (!order) return;
  const { candidates } = await get(`/api/orders/${order.id}/candidates`);
  let chosen = candidates.find((c) => !c.paused)?.courierId ?? null;
  const rows = candidates.map((c, i) => candidateRow(c, i === 0, c.courierId === chosen)).join('');
  const note = order.note
    ? `<div class="aviso aviso--critico">${icon('alerta')}<span><b>${t('assign.attention')}</b> ${esc(order.note)}</span></div>`
    : '';
  const empty = candidates.length
    ? ''
    : `<div class="aviso">${icon('alerta')}<span>${t('assign.noCouriers')}</span></div>`;
  const m = modal({
    title: order.courier ? t('assign.reassignTitle') : t('assign.title'),
    body: `<p>${t('assign.question', { store: esc(order.store.name), customer: esc(order.customer) })}</p>${note}${empty}
      <div role="radiogroup" aria-label="${t('order.courier')}" class="ops">${rows}</div><div id="conflito" aria-live="assertive"></div>`,
    actions: [
      { label: t('common.cancel') },
      {
        label: t('assign.confirm'),
        primary: true,
        run: async (box) => {
          const conflict = box.querySelector('#conflito');
          const fail = (text) => {
            conflict.innerHTML = `<div class="aviso" role="alert">${icon('alerta')}<span>${text}</span></div>`;
            return false;
          };
          if (!chosen) return fail(t('assign.pick'));
          try {
            await post(`/api/orders/${order.id}/assign`, {
              courierId: chosen,
              expectedCourierId: order.courier?.id ?? null,
            });
            await done(order.id);
            toast(
              t('assign.done', {
                courier: candidates.find((c) => c.courierId === chosen).courier.firstName,
                id: order.label,
              }),
            );
          } catch (error) {
            await done(order.id);
            return fail(apiMessage(error));
          }
        },
      },
    ],
  });
  const sync = () => {
    const button = m.el.querySelector('.btn--acao');
    button.disabled = !chosen;
    const who = candidates.find((c) => c.courierId === chosen)?.courier.firstName;
    button.textContent = who ? t('assign.confirmTo', { name: who }) : t('assign.confirm');
  };
  sync();
  m.el.querySelector('.ops').addEventListener('click', (e) => {
    const row = e.target.closest('.op');
    if (!row || row.disabled) return;
    chosen = row.dataset.e;
    m.el.querySelectorAll('.op').forEach((x) => x.setAttribute('aria-checked', String(x === row)));
    m.el.querySelector('#conflito').innerHTML = '';
    sync();
  });
}

export function cancelOrder(done) {
  const order = current();
  if (!order) return;
  confirmDialog({
    title: t('cancel.title', { id: order.label }),
    text: order.courier
      ? t('cancel.withCourier', { name: order.courier.firstName })
      : t('cancel.noCourier'),
    cancel: t('cancel.keep'),
    confirm: t('cancel.confirm'),
    run: async () => {
      try {
        await post(`/api/orders/${order.id}/cancel`);
        await done(order.id);
        toast(t('cancel.done', { id: order.label }));
      } catch (error) {
        toast(apiMessage(error));
      }
    },
  });
}
