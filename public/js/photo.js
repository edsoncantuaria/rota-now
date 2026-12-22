/* Courier photo picker: own button and preview; the native file input stays hidden.
   The image is downscaled to 512px in the browser; the server re-validates the bytes. */
import { ApiError } from './api.js';
import { t } from './i18n.js';
import { avatarHtml, esc, icon } from './ui.js';

const MAX_BYTES = 512 * 1024;
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** Redraws the picked image at most 512px on the long side, as JPEG. */
async function downscale(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size <= MAX_BYTES) return file;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
}

export async function uploadPhoto(courierId, blob) {
  const res = await fetch(`/api/couriers/${courierId}/photo`, {
    method: 'PUT',
    headers: { 'content-type': blob.type },
    body: blob,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'error');
  return data.photoUrl;
}

/**
 * Photo field for a courier form/detail. `courier` may be null (invite: the blob
 * is held and sent after creation). onChange(blob|null) reports a pending pick;
 * with `immediate`, picks upload at once and onSaved() runs.
 */
export function photoField({ courier = null, immediate = false, onChange, onSaved, onError }) {
  const el = document.createElement('div');
  el.className = 'campo foto-campo';
  let pending; // undefined = untouched, Blob = new pick, null = remove
  const current = () =>
    pending === undefined
      ? courier?.photoUrl
        ? { photoUrl: courier.photoUrl, firstName: courier.firstName }
        : { firstName: courier?.firstName ?? '?' }
      : pending
        ? { photoUrl: URL.createObjectURL(pending), firstName: courier?.firstName ?? '?' }
        : { firstName: courier?.firstName ?? '?' };

  function render() {
    const has = Boolean(current().photoUrl);
    el.innerHTML = `<span class="rotulo-campo" id="foto-rotulo">${t('team.photo')}</span>
      <div class="foto-linha">${avatarHtml(current(), 'avatar--foto')}
        <div class="foto-acoes">
          <button class="btn btn--pequeno" type="button" data-foto="pick">${icon('camera')}${t(has ? 'team.photoChange' : 'team.photoAdd')}</button>
          ${has ? `<button class="btn btn--texto" type="button" data-foto="remove">${t('team.photoRemove')}</button>` : ''}
        </div></div>
      <p class="micro">${t('team.photoHint')}</p><span class="erro" role="alert"></span>
      <input class="sr-only" type="file" accept="image/jpeg,image/png,image/webp" aria-labelledby="foto-rotulo" tabindex="-1">`;
    const input = el.querySelector('input[type=file]');
    el.querySelector('[data-foto=pick]').addEventListener('click', () => input.click());
    el.querySelector('[data-foto=remove]')?.addEventListener('click', async () => {
      pending = null;
      render();
      await commit();
    });
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (!file) return;
      const fail = (msg) => {
        el.querySelector('.erro').innerHTML = `${icon('alerta')}<span>${esc(msg)}</span>`;
        el.querySelector('.erro').style.display = 'flex';
      };
      if (!TYPES.includes(file.type)) return fail(t('team.photoInvalid'));
      try {
        const blob = await downscale(file);
        if (!blob || blob.size > MAX_BYTES) return fail(t('team.photoTooLarge'));
        pending = blob;
        render();
        await commit();
      } catch {
        fail(t('team.photoInvalid'));
      }
    });
  }

  async function commit() {
    if (!immediate) return onChange?.(pending);
    try {
      if (pending === null) {
        const res = await fetch(`/api/couriers/${courier.id}/photo`, { method: 'DELETE' });
        if (!res.ok) throw new ApiError(res.status, 'error');
        courier.photoUrl = null;
      } else if (pending) {
        courier.photoUrl = await uploadPhoto(courier.id, pending);
      }
      pending = undefined;
      render();
      onSaved?.();
    } catch (error) {
      onError?.(error);
    }
  }

  render();
  return {
    el,
    get pending() {
      return pending;
    },
  };
}
