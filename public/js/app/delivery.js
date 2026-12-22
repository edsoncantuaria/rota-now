/* Courier delivery step: code keypad and hold-to-confirm. */
import { ApiError, post } from '../api.js';
import { apiMessage } from '../forms.js';
import { clock, t } from '../i18n.js';
import { toast } from '../ui.js';
import { navigate, reportIssue } from './dialogs.js';
import { getToken } from './session.js';
import { $, A, order } from './state.js';
import { flush, stopTracking } from './tracker.js';

const HOLD_MS = 1000;

/** `hooks` = { paint, refresh, act } from the main controller. */
export function createDelivery(hooks) {
  function bindArrival() {
    for (const b of document.querySelectorAll('.teclado [data-t]'))
      b.addEventListener('click', () => typeDigit(b.dataset.t));
    $('#nav').addEventListener('click', navigate);
    $('#issue').addEventListener('click', reportIssue);
    $('#warn')?.addEventListener('click', () =>
      hooks
        .act(`/api/courier/orders/${order().id}/issue`, { kind: 'no_code' })
        .then(() => toast(t('app.dispatchWarned'))),
    );
    const hold = $('#hold');
    if (hold && !hold.disabled) bindHold(hold);
  }

  function typeDigit(key) {
    if (A.left <= 0) return;
    A.digits =
      key === '⌫' ? A.digits.slice(0, -1) : A.digits.length < 4 ? A.digits + key : A.digits;
    A.wrong = false;
    const received = $('#received')?.value ?? '';
    hooks.paint();
    if ($('#received')) $('#received').value = received;
    document.querySelector(`.teclado [data-t="${key}"]`)?.focus();
  }

  function bindHold(button) {
    let timer = 0;
    let holding = false;
    const label = button.querySelector('.rot');
    const start = () => {
      if (holding) return;
      holding = true;
      button.classList.add('segurando');
      label.textContent = t('app.holding');
      timer = setTimeout(finish, HOLD_MS);
    };
    const cancel = () => {
      holding = false;
      clearTimeout(timer);
      button.classList.remove('segurando');
      label.textContent = t('app.holdToConfirm');
    };
    button.addEventListener('pointerdown', (e) => (e.preventDefault(), start()));
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel', 'blur'])
      button.addEventListener(ev, cancel);
    button.addEventListener(
      'keydown',
      (e) => (e.key === 'Enter' || e.key === ' ') && !e.repeat && (e.preventDefault(), start()),
    );
    button.addEventListener('keyup', (e) => (e.key === 'Enter' || e.key === ' ') && cancel());
    button.addEventListener('contextmenu', (e) => e.preventDefault());
    button.focus();
  }

  async function finish() {
    const o = order();
    const receivedBy = $('#received')?.value.trim() ?? '';
    const startedAt = o.pickedUpAt;
    await flush().catch(() => {});
    try {
      await post(
        `/api/courier/orders/${o.id}/deliver`,
        { code: A.digits, receivedBy },
        { token: getToken() },
      );
      A.result = {
        time: clock(Date.now()),
        courier: A.me.courier.firstName,
        label: o.label,
        customer: o.customer,
        minutes: Math.max(1, Math.round((Date.now() - startedAt) / 60000)),
        receivedBy,
      };
      A.view = 'done';
      A.arrived = null;
      A.digits = '';
      stopTracking();
      await hooks.refresh();
    } catch (error) {
      A.digits = '';
      A.wrong = error instanceof ApiError && error.code === 'wrong_code';
      A.left = error.code === 'locked' ? 0 : (error.extra?.attemptsLeft ?? A.left);
      if (!A.wrong && error.code !== 'locked') toast(apiMessage(error));
      hooks.paint();
    }
  }

  return { bindArrival };
}
