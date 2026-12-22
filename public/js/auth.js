/* Sign in, create account, recover and reset password: validated here and on the server. */
import { ApiError, post, get } from './api.js';
import { loadCity, mapAria } from './city.js';
import { EMAIL, apiMessage, fieldError } from './forms.js';
import { LANGS, lang, setLang, t } from './i18n.js';
import { bbox, pointAt } from './geo.js';
import { createMap } from './map.js';
import { boot, icon, langSwitch } from './ui.js';

const $ = (s, root = document) => root.querySelector(s);
const TABS = ['entrar', 'criar', 'recuperar'];
const MIN_PASSWORD = 8;
const params = new URLSearchParams(location.search);

function show(name) {
  for (const tab of [...TABS, 'nova']) {
    const panel = $(`#p-${tab}`);
    if (panel) panel.hidden = tab !== name;
    const button = $(`#t-${tab}`);
    if (button) {
      button.setAttribute('aria-selected', String(tab === name));
      button.tabIndex = tab === name ? 0 : -1;
    }
  }
  $('#p-ok').hidden = true;
  $('.abas').hidden = name === 'nova';
  if (TABS.includes(name) && location.hash !== `#${name}`)
    history.replaceState(null, '', `${location.search}#${name}`);
}

function success(title, text, back = true) {
  for (const tab of [...TABS, 'nova']) $(`#p-${tab}`).hidden = true;
  $('.abas').hidden = true;
  $('#p-ok').hidden = false;
  $('#ok-icone').innerHTML = `${icon('ok')}${t('auth.done')}`;
  $('#ok-titulo').textContent = title;
  $('#ok-texto').textContent = text;
  $('#ok-voltar').hidden = !back;
  $('#ok-titulo').tabIndex = -1;
  $('#ok-titulo').focus();
}

function formError(id, message) {
  const slot = $(id);
  slot.classList.toggle('on', !!message);
  slot.innerHTML = message ? `${icon('alerta')}<span>${message}</span>` : '';
}

function strength(value) {
  const score =
    Number(value.length >= 10) +
    Number(/[A-Z]/.test(value) && /[a-z]/.test(value)) +
    Number(/\d/.test(value)) +
    Number(/[^A-Za-z0-9]/.test(value));
  if (value.length < MIN_PASSWORD)
    return t('auth.strengthMissing', { n: MIN_PASSWORD - value.length });
  return t(`auth.strength${Math.max(1, score)}`);
}

const checkPassword = (input) =>
  fieldError(input, input.value.length >= MIN_PASSWORD ? '' : t('err.password'));
const checkEmail = (input) =>
  fieldError(input, EMAIL.test(input.value.trim()) ? '' : t('err.email'));

async function submit(form, errorSlot, call, onOk) {
  formError(errorSlot, '');
  const button = form.querySelector('[type=submit]');
  button.disabled = true;
  try {
    await call();
    onOk();
  } catch (error) {
    formError(errorSlot, error instanceof ApiError ? apiMessage(error) : t('api.error'));
  } finally {
    button.disabled = false;
  }
}

function handlers() {
  $('[data-form=entrar]').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    if (
      ![
        checkEmail(f.email),
        fieldError(f.password, f.password.value ? '' : t('err.passwordRequired')),
      ].every(Boolean)
    )
      return f.querySelector('[aria-invalid="true"]').focus();
    submit(
      f,
      '#erro-login',
      () =>
        post(
          '/api/auth/login',
          { email: f.email.value.trim(), password: f.password.value },
          { redirect: false },
        ),
      () => {
        location.href = params.get('next')?.startsWith('/') ? params.get('next') : '/painel.html';
      },
    );
  });
  $('[data-form=criar]').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    const checks = [
      fieldError(f.business, f.business.value.trim().length >= 2 ? '' : t('err.business')),
      fieldError(f.name, f.name.value.trim().length >= 2 ? '' : t('err.yourName')),
      checkEmail(f.email),
      checkPassword(f.password),
    ];
    const accepted = f.accept.checked;
    $('#erro-aceite').classList.toggle('on', !accepted);
    $('#erro-aceite').innerHTML = accepted ? '' : `${icon('alerta')}${t('err.accept')}`;
    if (!checks.every(Boolean) || !accepted)
      return (f.querySelector('[aria-invalid="true"]') ?? f.accept).focus();
    submit(
      f,
      '#erro-criar',
      () =>
        post(
          '/api/auth/register',
          {
            business: f.business.value.trim(),
            name: f.name.value.trim(),
            email: f.email.value.trim(),
            password: f.password.value,
          },
          { redirect: false },
        ),
      () => (location.href = '/painel.html'),
    );
  });
  $('[data-form=recuperar]').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    if (!checkEmail(f.email)) return f.email.focus();
    submit(
      f,
      '#erro-recuperar',
      () => post('/api/auth/forgot', { email: f.email.value.trim() }, { redirect: false }),
      () => success(t('auth.checkMail'), t('auth.checkMailBody')),
    );
  });
  $('[data-form=redefinir]').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    if (!checkPassword(f.password)) return f.password.focus();
    submit(
      f,
      '#erro-redefinir',
      () =>
        post(
          '/api/auth/reset',
          { token: params.get('reset'), password: f.password.value },
          { redirect: false },
        ),
      () => {
        history.replaceState(null, '', '/entrar.html#entrar');
        success(t('auth.resetDone'), t('auth.resetDoneBody'));
      },
    );
  });
}

function wireChrome() {
  for (const tab of TABS) $(`#t-${tab}`).addEventListener('click', () => show(tab));
  $('.abas').addEventListener('keydown', (e) => {
    const i = TABS.indexOf(document.activeElement.id.replace('t-', ''));
    if (i < 0 || !['ArrowRight', 'ArrowLeft'].includes(e.key)) return;
    const next = TABS[(i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length];
    show(next);
    $(`#t-${next}`).focus();
  });
  document.addEventListener('click', (e) => {
    const go = e.target.closest('[data-ir]');
    if (go) {
      show(go.dataset.ir);
      $(`#t-${go.dataset.ir}`).focus();
    }
    const toggle = e.target.closest('[data-ver]');
    if (toggle) {
      const input = toggle.parentNode.querySelector('input');
      const shown = input.type === 'text';
      input.type = shown ? 'password' : 'text';
      toggle.textContent = t(shown ? 'auth.show' : 'auth.hide');
      toggle.setAttribute('aria-pressed', String(!shown));
      toggle.setAttribute('aria-label', t(shown ? 'auth.showPassword' : 'auth.hidePassword'));
    }
  });
  for (const toggle of document.querySelectorAll('[data-ver]')) {
    toggle.textContent = t('auth.show');
    toggle.setAttribute('aria-label', t('auth.showPassword'));
  }
  $('#c-senha').addEventListener(
    'input',
    (e) => ($('#forca').textContent = e.target.value ? strength(e.target.value) : ''),
  );
  langSwitch($('#idioma'), setLang, lang, LANGS);
}

async function backdrop() {
  const city = await loadCity();
  const map = createMap($('#mapa'), city, mapAria(city));
  const route = [
    [1, 1],
    [1, 3],
    [5, 3],
  ].map(([ix, iy]) => [city.grid.x[ix], city.grid.y[iy]]);
  map.route('a', route, { active: true, progress: 0.75 });
  map.pin('l', 'store', { x: route[0][0], y: route[0][1] });
  map.pin('d', 'dest', { x: route[2][0], y: route[2][1], scale: 1.1 });
  const at = pointAt(route, 0.75);
  map.pin('c', 'courier', { x: at[0], y: at[1], letter: t('legend.courierLetter'), scale: 1.2 });
  const frame = () =>
    map.camera(
      bbox(route, 60),
      innerWidth > 860
        ? { e: 120, d: 560, t: 80, b: 80 }
        : { e: 10, d: 10, t: 80, b: innerHeight * 0.55 },
      1.4,
    );
  frame();
  addEventListener('resize', frame);
}

async function start() {
  boot();
  wireChrome();
  handlers();
  const session = await get('/api/auth/session', { redirect: false }).catch(() => ({
    signedIn: false,
  }));
  if (session.signedIn && !params.get('reset'))
    location.replace(params.get('next')?.startsWith('/') ? params.get('next') : '/painel.html');
  if (params.get('reset')) show('nova');
  else show(TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'entrar');
  backdrop();
}

document.addEventListener('DOMContentLoaded', start);
