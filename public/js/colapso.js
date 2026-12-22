/* Fila colapsável: a coluna da esquerda recolhe para uma faixa estreita (só abas/ícones)
 * para dar largura ao mapa. Estado persistido em localStorage. */
import { icon } from './ui.js';

const KEY = 'rodek:fila';

export const filaEstreita = () => localStorage.getItem(KEY) === 'estreita';

/** Adiciona o botão de colapso no topo da coluna e aplica o estado lembrado. */
export function wireCollapse(button, labels, after = () => {}) {
  if (!button) return;
  const apply = (estreita) => {
    document.body.dataset.fila = estreita ? 'estreita' : 'larga';
    button.innerHTML = icon(estreita ? 'expande' : 'colapsa');
    button.setAttribute('aria-label', estreita ? labels.abrir : labels.fechar);
    button.setAttribute('aria-expanded', String(!estreita));
    after();
  };
  button.addEventListener('click', () => {
    const estreita = document.body.dataset.fila !== 'estreita';
    localStorage.setItem(KEY, estreita ? 'estreita' : 'larga');
    apply(estreita);
  });
  apply(filaEstreita());
}
