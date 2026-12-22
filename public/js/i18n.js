/* Rodek i18n: EN by default, pt-BR and es follow the browser language. One flat dictionary per language. */
import en from './i18n/en.js';
import es from './i18n/es.js';
import ptBR from './i18n/pt-BR.js';

const DICTS = { 'pt-BR': ptBR, en, es };
export const LANGS = [
  ['pt-BR', 'Português'],
  ['en', 'English'],
  ['es', 'Español'],
];
const KEY = 'rodek.lang';
const TIMEZONE = 'America/Sao_Paulo';

function detect() {
  const saved = localStorage.getItem(KEY);
  if (saved && DICTS[saved]) return saved;
  for (const wanted of navigator.languages ?? [navigator.language]) {
    if (wanted?.toLowerCase().startsWith('pt')) return 'pt-BR';
    if (wanted?.toLowerCase().startsWith('es')) return 'es';
    if (wanted?.toLowerCase().startsWith('en')) return 'en';
  }
  return 'en';
}

export const lang = detect();
document.documentElement.lang = lang;

export function t(key, vars = {}) {
  const text = DICTS[lang][key] ?? en[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? ''));
}

export function setLang(next) {
  localStorage.setItem(KEY, next);
  location.reload();
}

/** Static markup: data-i18n="key" for text, data-i18n-attr="aria-label:key;placeholder:key" for attributes. */
export function applyStatic(root = document) {
  for (const node of root.querySelectorAll('[data-i18n]')) node.textContent = t(node.dataset.i18n);
  for (const node of root.querySelectorAll('[data-i18n-attr]')) {
    for (const pair of node.dataset.i18nAttr.split(';')) {
      const [attr, key] = pair.split(':');
      if (attr && key) node.setAttribute(attr, t(key));
    }
  }
  const title = document.querySelector('title[data-i18n]');
  if (title) document.title = t(title.dataset.i18n);
}

const formatter = (options) =>
  new Intl.DateTimeFormat(lang, { timeZone: TIMEZONE, hourCycle: 'h23', ...options });
export const clock = (ms) => formatter({ hour: '2-digit', minute: '2-digit' }).format(ms);
export const shortDay = (ms) => formatter({ day: '2-digit', month: '2-digit' }).format(ms);
export const longDay = (ms) =>
  formatter({ weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }).format(ms);
export const km = (meters) =>
  (meters / 1000).toLocaleString(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Money in the operation's currency (cents), for the payment receipt. */
export const money = (cents, currency = 'BRL') =>
  (cents / 100).toLocaleString(lang, { style: 'currency', currency });
export const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Formats a Brazilian phone ("21999990000") for display. */
export function formatPhone(digits) {
  const d = String(digits).replace(/\D/g, '');
  return d.length === 11
    ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
    : d.length === 10
      ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
      : d;
}
