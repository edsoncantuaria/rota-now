/* Client-side validation helpers. The server stays the authority: these mirror its rules for fast feedback. */
import { icon } from './icons.js';
import { t } from './i18n.js';

export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Brazilian phone: digits only, optional +55 prefix, 10 or 11 digits (area code + number). */
export function normalizePhone(value) {
  return value.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
}
export const validPhone = (value) => /^[1-9]{2}9?\d{8}$/.test(normalizePhone(value));

/** Marks the field and writes its message into the sibling .erro (empty message clears it). Returns validity. */
export function fieldError(input, message) {
  input.setAttribute('aria-invalid', message ? 'true' : 'false');
  const holder = input.closest('.campo') ?? input.parentNode;
  const slot = holder.querySelector('.erro');
  if (slot) {
    slot.innerHTML = message ? `${icon('alerta')}<span>${message}</span>` : '';
    slot.setAttribute('role', 'alert');
    input.setAttribute(
      'aria-describedby',
      slot.id || (slot.id = `e${Math.random().toString(36).slice(2, 8)}`),
    );
  }
  return !message;
}

/** Shows the server's per-field complaints (details: [{field, code}]) using the same messages as the client. */
export function showServerErrors(form, error) {
  let shown = false;
  for (const { field } of error.details ?? []) {
    const input = form.querySelector(`[name="${field}"]`);
    if (input) shown = !fieldError(input, t(`err.${field}`)) || shown;
  }
  return shown;
}

export const apiMessage = (error) =>
  t(`api.${error.code}`) === `api.${error.code}` ? t('api.error') : t(`api.${error.code}`);
