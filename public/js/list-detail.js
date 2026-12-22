/* Shared skeleton of the pages "list + detail over the map" (history, team). */
import { wireCollapse } from './colapso.js';
import { icon } from './icons.js';
import { esc } from './ui.js';
import { t } from './i18n.js';

const $ = (s) => document.querySelector(s);
const small = () => window.matchMedia('(max-width: 1100px)').matches;

export const emptyHtml = (q) =>
  `<li class="vazio"><h2 class="h3">${t('list.nothing')}</h2><p>${q ? t('list.noneSearch', { q: esc(q) }) : t('list.noItems')}</p><button class="btn btn--pequeno" type="button" data-limpar>${t('list.clear')}</button></li>`;

export const skeletonRows = () => `<li class="esqueleto"><i></i><i></i><i></i></li>`.repeat(3);

export function detailHeader(label, title, extra = '') {
  return `<div class="inspetor__topo"><button class="btn btn--icone inspetor__voltar" type="button" id="voltar" aria-label="${t('list.back')}">${icon('voltar')}</button>
    <div class="t"><span class="rotulo">${esc(label)}</span><h2 class="num">${esc(title)}</h2></div>
    <div style="margin-left:auto;display:flex;gap:6px;align-items:center">${extra}<button class="btn btn--icone folha-alca" id="alca-ins" type="button" aria-label="${t('board.toggleDetail')}">${icon('baixo')}</button></div></div>`;
}

/**
 * cfg: { map, box(id) -> bbox|null, onSelect(id), onClear(), afterDetail() }.
 * The page owns its data; this owns selection chrome: zoom buttons, sheet, back button, framing.
 */
export function createListDetail(cfg) {
  const { map } = cfg;
  const state = { sel: null };
  $('#ico-busca').innerHTML = icon('busca');
  $('#z-mais').innerHTML = icon('zoommais');
  $('#z-menos').innerHTML = icon('zoommenos');
  $('#z-foco').innerHTML = icon('alvo');
  $('#alca-fila').innerHTML = icon('baixo');

  const margins = () => {
    const rect = (s) => $(s).getBoundingClientRect();
    if (!small())
      return {
        e: rect('.fila').right + 16,
        d: $('#inspetor').childElementCount ? innerWidth - rect('#inspetor').left + 16 : 16,
        t: rect('.topo').bottom + 12,
        b: 16,
      };
    const sheet = document.body.dataset.vista === 'fila' ? rect('.fila') : rect('#inspetor');
    return { e: 12, d: 12, t: rect('.topo').bottom + 12, b: innerHeight - sheet.top + 12 };
  };
  const frame = () => {
    const box = cfg.box(state.sel);
    if (box) map.camera(box, margins(), 1.5);
  };
  wireCollapse(
    $('#colapsa-fila'),
    { fechar: t('board.collapse'), abrir: t('board.expand') },
    frame,
  );
  const view = (v) => {
    document.body.dataset.vista = v;
    document.body.dataset.folha = 'alta';
  };
  const toggleSheet = () => {
    document.body.dataset.folha = document.body.dataset.folha === 'alta' ? 'baixa' : 'alta';
    setTimeout(frame, 30);
  };

  $('#alca-fila').addEventListener('click', toggleSheet);
  $('#inspetor').addEventListener('click', (e) => {
    if (e.target.closest('#voltar')) {
      view('fila');
      frame();
    }
    if (e.target.closest('#alca-ins')) toggleSheet();
  });
  $('#lista').addEventListener('click', (e) => {
    if (e.target.closest('[data-limpar]')) return cfg.onClear();
    const row = e.target.closest('.pedido');
    if (row) api.select(row.dataset.id, true);
  });
  $('#z-mais').addEventListener('click', () => map.zoom(1.3));
  $('#z-menos').addEventListener('click', () => map.zoom(1 / 1.3));
  $('#z-foco').addEventListener('click', frame);
  window.addEventListener('resize', frame);

  const api = {
    state,
    frame,
    async select(id, open) {
      state.sel = id;
      if (open && small()) view('detalhe');
      await cfg.onSelect(id);
      frame();
    },
  };
  return api;
}
