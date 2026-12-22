/* Address suggestions for the new-order dialog: debounce, GET /api/geocode, pick → coordinates.
 * The suggestion list reuses the floating menu card of the design system. */

import { get } from '../api.js';
import { t } from '../i18n.js';
import { esc } from '../ui.js';

const DEBOUNCE_MS = 350;
const MIN_QUERY = 4;

export function addressSearch(input, onPick) {
  const campo = input.closest('.campo');
  campo.style.position = 'relative';
  const list = document.createElement('div');
  list.className = 'menu';
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', t('order.searchLabel'));
  list.hidden = true;
  campo.appendChild(list);
  const close = () => (list.hidden = true);
  let timer = 0;
  let results = [];

  const render = (items) => {
    results = items;
    list.innerHTML = items.length
      ? items
          .map(
            (r, i) =>
              `<button type="button" role="option" data-i="${i}"><span>${esc(r.label)}</span></button>`,
          )
          .join('')
      : `<span class="micro">${esc(t('order.searchNone'))}</span>`;
    list.hidden = false;
  };

  const search = async () => {
    const q = input.value.trim();
    if (q.length < MIN_QUERY) return close();
    try {
      const data = await get(`/api/geocode?q=${encodeURIComponent(q)}`);
      render(data.results ?? []);
    } catch {
      close();
    }
  };

  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(search, DEBOUNCE_MS);
  });
  input.addEventListener('keydown', (e) => e.key === 'Escape' && close());
  document.addEventListener('click', (e) => !campo.contains(e.target) && close());
  list.addEventListener('mousedown', (e) => e.preventDefault());
  list.addEventListener('click', (e) => {
    const button = e.target.closest('[data-i]');
    const picked = button ? results[Number(button.dataset.i)] : null;
    if (!picked) return;
    close();
    onPick(picked);
  });
  return { close };
}
