/* Courier app dialogs: navigation hand-off and problem report. */
import { post } from '../api.js';
import { apiMessage } from '../forms.js';
import { t } from '../i18n.js';
import { icon, modal, toast } from '../ui.js';
import { getToken } from './session.js';
import { A, order } from './state.js';

const ISSUES = ['absent', 'address', 'no_code', 'other'];

export function navigate() {
  const o = order();
  const target = A.view === 'pickup' ? o.store : o.dest;
  const where = `${target.lat},${target.lng}`;
  const links = {
    'Google Maps': `https://www.google.com/maps/dir/?api=1&destination=${where}`,
    Waze: `https://waze.com/ul?ll=${where}&navigate=yes`,
  };
  const m = modal({
    title: t('app.navTitle'),
    body: `<p>${t('app.navBody', { dest: A.view === 'pickup' ? o.store.name : o.address })}</p>
      <div class="opcoes-nav">${Object.keys(links)
        .map(
          (n) =>
            `<button class="btn btn--grande" type="button" data-app="${n}">${icon('mapa')}${n}</button>`,
        )
        .join('')}</div>`,
    actions: [{ label: t('common.back') }],
  });
  m.el.querySelector('.opcoes-nav').addEventListener('click', (e) => {
    const b = e.target.closest('[data-app]');
    if (!b) return;
    window.open(links[b.dataset.app], '_blank', 'noopener');
    m.close();
  });
}

export function reportIssue() {
  const options = ISSUES.map(
    (k, i) =>
      `<label class="check"><input type="radio" name="exc" value="${k}"${i === 0 ? ' checked' : ''}><span>${t(`issue.${k}`)}</span></label>`,
  ).join('');
  modal({
    title: t('app.issueTitle'),
    body: `<p>${t('app.issueBody')}</p><div class="opcoes-exc" role="radiogroup" aria-label="${t('app.issueKind')}">${options}</div>`,
    actions: [
      { label: t('common.back') },
      {
        label: t('app.issueSend'),
        primary: true,
        run: async (box) => {
          const kind = box.querySelector('input:checked').value;
          try {
            await post(`/api/courier/orders/${order().id}/issue`, { kind }, { token: getToken() });
            toast(t('app.issueSent', { what: t(`issue.${kind}`).toLowerCase() }));
          } catch (error) {
            toast(apiMessage(error));
            return false;
          }
        },
      },
    ],
  });
}
