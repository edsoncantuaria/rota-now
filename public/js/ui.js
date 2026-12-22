/* Rodek shared UI: escaping, info popovers, menu, system modal (never alert/confirm/prompt), toast. */
import { icon } from './icons.js';
import { applyStatic, t } from './i18n.js';

export { icon };

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESCAPES[c]);

export const logoMark = () =>
  '<svg viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="6" fill="#1D6FB8"/><path d="M11.4 20.6a1.4 1.4 0 0 0 1.2 0l5.2-3a1.4 1.4 0 0 0 .7-1.2V8.6a1.4 1.4 0 0 0-.7-1.2l-5.2-3a1.4 1.4 0 0 0-1.2 0l-5.2 3a1.4 1.4 0 0 0-.7 1.2v7.8a1.4 1.4 0 0 0 .7 1.2z" fill="none" stroke="#FFFFFF" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 20.4V12" stroke="#FFFFFF" stroke-width="1.7" stroke-linecap="round"/><path d="M4.4 7.6 12 12l7.6-4.4" fill="none" stroke="#FFFFFF" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="m13.6 16.4 2.1 2.1 3.6-3.6" fill="none" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const CLOSE_ALL = 'rodek:close-popovers';

/** ⓘ popover: <span class="info" data-info="text"> becomes a button that opens a small note. */
export function initInfos(root = document) {
  for (const wrap of root.querySelectorAll('.info[data-info]:not([data-ready])')) {
    wrap.dataset.ready = '1';
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-label', wrap.dataset.label ?? t('common.moreInfo'));
    button.setAttribute('aria-expanded', 'false');
    button.textContent = 'i';
    wrap.appendChild(button);
    let pop = null;
    const close = () => {
      pop?.remove();
      pop = null;
      button.setAttribute('aria-expanded', 'false');
    };
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      if (pop) return close();
      document.dispatchEvent(new CustomEvent(CLOSE_ALL));
      pop = document.createElement('div');
      pop.className = `popover ${wrap.dataset.pos ?? ''}`;
      pop.setAttribute('role', 'status');
      pop.textContent = wrap.dataset.info;
      wrap.appendChild(pop);
      button.setAttribute('aria-expanded', 'true');
      const box = pop.getBoundingClientRect();
      if (box.right > innerWidth - 8)
        Object.assign(pop.style, { transform: 'none', left: 'auto', right: '0' });
      else if (box.left < 8) Object.assign(pop.style, { transform: 'none', left: '0' });
    });
    document.addEventListener(CLOSE_ALL, close);
    document.addEventListener('click', close);
    document.addEventListener('keydown', (event) => event.key === 'Escape' && close());
  }
}

/** ⋯ menu. items: [{label, action, danger, icon} | '-'] or a function returning them. */
export function menu(button, items, { above = false } = {}) {
  let open = null;
  const close = (restoreFocus) => {
    if (!open) return;
    open.remove();
    open = null;
    button.setAttribute('aria-expanded', 'false');
    if (restoreFocus) button.focus();
  };
  button.setAttribute('aria-haspopup', 'menu');
  button.setAttribute('aria-expanded', 'false');
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    if (open) return close(true);
    document.dispatchEvent(new CustomEvent(CLOSE_ALL));
    const box = document.createElement('div');
    box.className = `menu${above ? ' acima' : ''}`;
    box.setAttribute('role', 'menu');
    for (const item of typeof items === 'function' ? items() : items) {
      if (item === '-') {
        box.appendChild(document.createElement('hr'));
        continue;
      }
      const entry = document.createElement('button');
      entry.type = 'button';
      entry.setAttribute('role', 'menuitem');
      if (item.danger) entry.className = 'perigo';
      entry.innerHTML = `${item.icon ? icon(item.icon) : ''}<span>${esc(item.label)}</span>`;
      entry.addEventListener('click', () => {
        close(false);
        item.action();
      });
      box.appendChild(entry);
    }
    button.parentNode.appendChild(box);
    open = box;
    button.setAttribute('aria-expanded', 'true');
    if (box.getBoundingClientRect().left < 8)
      Object.assign(box.style, { right: 'auto', left: '0' });
    box.querySelector('button')?.focus();
    box.addEventListener('keydown', (e) => {
      const all = [...box.querySelectorAll('button')];
      const at = all.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        all[(at + 1) % all.length].focus();
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        all[(at - 1 + all.length) % all.length].focus();
      }
    });
  });
  document.addEventListener('click', () => close(false));
  document.addEventListener(CLOSE_ALL, () => close(false));
  document.addEventListener('keydown', (e) => e.key === 'Escape' && open && close(true));
}

/**
 * System modal. actions: [{label, primary, run(modalEl) -> false to keep open}].
 * Has its own close button, Esc, focus trap and returns focus to the opener.
 */
export function modal({ title, body = '', actions = [], alert = false, onClose }) {
  const opener = document.activeElement;
  const veil = document.createElement('div');
  veil.className = 'veu';
  const box = document.createElement('div');
  box.className = 'modal placa';
  box.setAttribute('role', alert ? 'alertdialog' : 'dialog');
  box.setAttribute('aria-modal', 'true');
  const titleId = `m${Math.random().toString(36).slice(2, 7)}`;
  box.setAttribute('aria-labelledby', titleId);
  box.innerHTML = `<button class="btn btn--icone modal__fechar" type="button" aria-label="${esc(t('common.close'))}">${icon('fechar')}</button><h2 id="${titleId}">${esc(title)}</h2>${body}<div class="modal__acoes"></div>`;
  const bar = box.querySelector('.modal__acoes');
  const close = () => {
    veil.remove();
    document.removeEventListener('keydown', onKey, true);
    opener?.focus?.();
    onClose?.();
  };
  for (const action of actions) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `btn${action.primary ? ' btn--acao' : ''}`;
    b.textContent = action.label;
    b.addEventListener('click', async () => {
      if ((await action.run?.(box, b)) !== false) close();
    });
    bar.appendChild(b);
  }
  box.querySelector('.modal__fechar').addEventListener('click', close);
  function onKey(e) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    }
    if (e.key !== 'Tab') return;
    const focusable = box.querySelectorAll(
      'button:not([disabled]), input, select, textarea, [href], [role=combobox]',
    );
    if (!focusable.length) return;
    const [first, last] = [focusable[0], focusable[focusable.length - 1]];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }
  document.addEventListener('keydown', onKey, true);
  veil.appendChild(box);
  document.body.appendChild(veil);
  veil.addEventListener('mousedown', (e) => e.target === veil && !alert && close());
  initInfos(box);
  (
    box.querySelector('[autofocus]') ??
    box.querySelector('input, select, textarea') ??
    (alert ? bar.querySelector('.btn:not(.btn--acao)') : null) ??
    bar.querySelector('.btn')
  )?.focus();
  return { close, el: box };
}

/** Courier avatar: the photo when there is one, else the initial on an asphalt plate. */
export const avatarHtml = (courier, extra = '') =>
  courier?.photoUrl
    ? `<span class="avatar avatar--img ${extra}" aria-hidden="true"><img src="${esc(courier.photoUrl)}" alt=""></span>`
    : `<span class="avatar ${extra}" aria-hidden="true">${esc(courier?.firstName?.[0] ?? '?')}</span>`;

export function confirmDialog({ title, text, cancel, confirm, run }) {
  return modal({
    title,
    alert: true,
    body: `<p>${esc(text)}</p>`,
    actions: [{ label: cancel ?? t('common.back') }, { label: confirm, primary: true, run }],
  });
}

export function toast(text) {
  let host = document.querySelector('.toasts');
  if (!host) {
    host = document.createElement('div');
    host.className = 'toasts';
    host.setAttribute('aria-live', 'polite');
    document.body.appendChild(host);
  }
  const node = document.createElement('div');
  node.className = 'toast';
  node.textContent = text;
  host.appendChild(node);
  setTimeout(() => node.remove(), 3800);
}

/** Language dropdown with flags; the page reloads in the new language. */
const FLAGS = { 'pt-BR': ['br', 'PT'], en: ['us', 'EN'], es: ['es', 'ES'] };
export function langSwitch(host, setLang, current, langs) {
  const [, short] = FLAGS[current] ?? FLAGS.en;
  const label = langs.find(([code]) => code === current)?.[1] ?? current;
  const img = (code) =>
    `<img class="flag" src="flags/${FLAGS[code][0]}.svg" alt="" width="20" height="15">`;
  const check =
    '<svg class="idioma-check" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12l5 5L20 6"/></svg>';
  host.innerHTML =
    `<button type="button" class="idioma-btn" aria-haspopup="menu" aria-expanded="false" aria-label="${short}, ${esc(label)}">${img(current)}<span class="idioma-cod">${short}</span>` +
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>' +
    '<div class="idioma-menu" role="menu" hidden>' +
    langs
      .map(
        ([code, name]) =>
          `<button type="button" role="menuitemradio" aria-checked="${code === current}" data-lang="${code}" lang="${code}"${code === current ? ' class="ativo"' : ''}>${img(code)}${esc(name)}${code === current ? check : ''}</button>`,
      )
      .join('') +
    '</div>';
  const btn = host.querySelector('.idioma-btn');
  const menu = host.querySelector('.idioma-menu');
  const close = () => {
    menu.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
  };
  btn.addEventListener('click', () => {
    menu.hidden = !menu.hidden;
    btn.setAttribute('aria-expanded', String(!menu.hidden));
  });
  document.addEventListener('click', (e) => {
    if (!host.contains(e.target)) close();
  });
  host.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });
  menu.addEventListener('click', (e) => {
    const b = e.target.closest('[data-lang]');
    if (!b) return;
    if (b.dataset.lang !== current) setLang(b.dataset.lang);
    else close();
  });
}

export function boot() {
  applyStatic();
  initInfos();
  for (const node of document.querySelectorAll('[data-marca]')) node.innerHTML = logoMark();
  for (const node of document.querySelectorAll('[data-ico]'))
    node.innerHTML = icon(node.dataset.ico);
}
