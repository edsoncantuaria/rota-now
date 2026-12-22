/* Dropdown of the design system (replaces the native <select>): combobox button + listbox. */
import { icon } from './icons.js';
import { esc } from './ui.js';

/* Chevron de estado com morph de mola (sem bundler: equivalente à mão, sem CDN).
   Fechado/aberto seguem o aria-expanded do botão; reduced-motion troca direto. */
function morphChevron(botao, caminho) {
  let t = botao.getAttribute('aria-expanded') === 'true' ? 1 : 0;
  let velocidade = 0;
  let quadro = 0;
  const pintar = () => {
    caminho.setAttribute('d', 'm6 ' + (9 + 6 * t) + ' 6 ' + (6 - 12 * t) + ' 6 ' + (12 * t - 6));
  };
  pintar();
  new MutationObserver(() => {
    const alvo = botao.getAttribute('aria-expanded') === 'true' ? 1 : 0;
    cancelAnimationFrame(quadro);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      t = alvo;
      velocidade = 0;
      pintar();
      return;
    }
    let anterior = performance.now();
    const passo = (agora) => {
      const dt = Math.min(0.032, (agora - anterior) / 1000);
      anterior = agora;
      velocidade += (320 * (alvo - t) - 26 * velocidade) * dt;
      t += velocidade * dt;
      pintar();
      if (Math.abs(alvo - t) > 0.001 || Math.abs(velocidade) > 0.01) {
        quadro = requestAnimationFrame(passo);
      } else {
        t = alvo;
        velocidade = 0;
        pintar();
      }
    };
    quadro = requestAnimationFrame(passo);
  }).observe(botao, { attributes: true, attributeFilter: ['aria-expanded'] });
}

let counter = 0;

/**
 * createDropdown({label, options: [{value, label}], value, onChange}) -> { el, get value() }
 * `label` is the visible caption (kept for assistive tech even when hidden with hideLabel).
 */
export function createDropdown({ label, options, value, onChange, hideLabel = false }) {
  const id = `dd${(counter += 1)}`;
  const root = document.createElement('div');
  root.className = 'dd campo';
  root.innerHTML = `<span class="campo__rotulo${hideLabel ? ' sr-only' : ''}" id="${id}-l">${esc(label)}</span>
    <button type="button" class="dd__botao" id="${id}-b" role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-controls="${id}-lst" aria-labelledby="${id}-l ${id}-b"><span></span>${icon('baixo')}</button>
    <div class="dd__lista" id="${id}-lst" role="listbox" aria-labelledby="${id}-l" hidden></div>`;
  const button = root.querySelector('.dd__botao');
  morphChevron(button, button.querySelector('.ico path'));
  const list = root.querySelector('.dd__lista');
  let current = options.some((o) => o.value === value) ? value : options[0]?.value;
  let active = -1;

  const labelOf = (v) => options.find((o) => o.value === v)?.label ?? '';
  const paint = () => {
    button.firstElementChild.textContent = labelOf(current);
    list.innerHTML = options
      .map(
        (o, i) =>
          `<div class="dd__opcao${i === active ? ' ativa' : ''}" role="option" id="${id}-o${i}" data-i="${i}" aria-selected="${o.value === current}">${esc(o.label)}</div>`,
      )
      .join('');
    if (active >= 0) button.setAttribute('aria-activedescendant', `${id}-o${active}`);
    else button.removeAttribute('aria-activedescendant');
  };
  const open = () => {
    active = Math.max(
      0,
      options.findIndex((o) => o.value === current),
    );
    list.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    paint();
    list.querySelector('.ativa')?.scrollIntoView({ block: 'nearest' });
  };
  const close = () => {
    list.hidden = true;
    active = -1;
    button.setAttribute('aria-expanded', 'false');
    paint();
  };
  const choose = (i) => {
    const next = options[i]?.value;
    close();
    if (next === undefined || next === current) return;
    current = next;
    paint();
    onChange?.(current);
  };

  button.addEventListener('click', () => (list.hidden ? open() : close()));
  button.addEventListener('keydown', (e) => {
    const isOpen = !list.hidden;
    if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      if (!isOpen) return open();
      active = (active + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length;
      paint();
      list.querySelector('.ativa')?.scrollIntoView({ block: 'nearest' });
    } else if ((e.key === 'Enter' || e.key === ' ') && isOpen) {
      e.preventDefault();
      choose(active);
    } else if (e.key === 'Escape' && isOpen) {
      e.stopPropagation();
      close();
    } else if (e.key === 'Tab' && isOpen) close();
  });
  list.addEventListener('mousedown', (e) => e.preventDefault());
  list.addEventListener('click', (e) => {
    const item = e.target.closest('[data-i]');
    if (item) choose(Number(item.dataset.i));
  });
  document.addEventListener('click', (e) => !root.contains(e.target) && !list.hidden && close());
  paint();

  return {
    el: root,
    get value() {
      return current;
    },
    set value(v) {
      current = v;
      paint();
    },
  };
}
