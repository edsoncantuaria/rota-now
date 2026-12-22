/* Landing: prova interativa com a regra real do código de 4 dígitos, revela on scroll e FAQ próprio. */
import { loadCity, mapAria } from './city.js';
import { bbox, pointAt } from './geo.js';
import { LANGS, lang, setLang, t } from './i18n.js';
import { createMap } from './map.js';
import { boot, esc, icon, langSwitch } from './ui.js';

const $ = (s) => document.querySelector(s);
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
document.documentElement.classList.add('js');

const DEMO_CODE = '2042';
const STEPS = ['land.dS1', 'land.dS2', 'land.dS3', 'land.dS4', 'land.dS5'];
const EVENTS = ['land.dE1', 'land.dE2', 'land.dE3', 'land.dE4', 'land.dE5'];

const gridRoute = (city, nodes) => nodes.map(([ix, iy]) => [city.grid.x[ix], city.grid.y[iy]]);

/** A demo route: store at (1,1), turns, drop-off at (5,2). */
const demoRoute = (city) =>
  gridRoute(city, [
    [1, 1],
    [1, 3],
    [5, 3],
    [5, 2],
  ]);

function demo(city) {
  const map = createMap($('#mapa-demo'), city, mapAria(city));
  const route = demoRoute(city);
  map.route('demo', route, { active: true, progress: 0 });
  map.pin('l', 'store', { x: route[0][0], y: route[0][1] });
  map.pin('d', 'dest', { x: route[3][0], y: route[3][1], scale: 1.1 });
  map.pin('c', 'courier', { x: route[0][0], y: route[0][1], letter: 'D', scale: 1.1 });
  map.follow(true);
  const frame = () => map.camera(bbox(route, 60), { e: 12, d: 12, t: 12, b: 12 }, 1.4, 0.7);
  frame();
  addEventListener('resize', frame);

  const step = (p) => {
    const [x, y] = pointAt(route, p);
    map.move('c', x, y);
    map.trail('demo', p);
  };

  const passos = $('#passos');
  passos.innerHTML = STEPS.map(
    (key, i) => `<li data-i="${i}"><i class="num">${i + 1}</i><span>${t(key)}</span></li>`,
  ).join('');

  const avancar = $('#demo-avancar');
  const estado = $('#demo-estado');
  const codigoBox = $('#codigo-demo');
  const tambor = $('#tambor');
  const input = $('#demo-codigo');
  const erro = $('#demo-erro');
  let stepAt = 0;
  let attempts = 0;
  let locked = false;
  let done = false;

  const showEstado = (key, vars) => {
    estado.hidden = false;
    estado.innerHTML = `<span class="micro">${esc(t(key, vars))}</span>`;
  };

  const drum = () => {
    tambor.innerHTML = DEMO_CODE.split('')
      .map((d, i) => `<b style="--i:${i}"><span>${d}</span></b>`)
      .join('');
  };

  const paint = () => {
    passos.querySelectorAll('li').forEach((li, i) => {
      li.className = i < stepAt ? 'passou' : i === stepAt ? 'atual' : '';
      if (i === stepAt) li.setAttribute('aria-current', 'step');
      else li.removeAttribute('aria-current');
    });
    const progress = stepAt >= 3 ? 1 : stepAt / 4;
    step(progress);
    if (stepAt <= 3) showEstado(EVENTS[stepAt]);
    codigoBox.hidden = stepAt !== 3;
    erro.textContent = '';
    if (done) {
      showEstado('land.dDone');
      avancar.textContent = t('land.dReset');
      avancar.hidden = false;
      return;
    }
    if (locked) {
      estado.classList.add('travado');
      showEstado('land.dLocked');
      avancar.textContent = t('land.dReset');
      avancar.hidden = false;
      return;
    }
    estado.classList.remove('travado');
    if (stepAt === 3) {
      avancar.hidden = true;
      input.focus();
    } else {
      avancar.hidden = false;
      avancar.textContent = t(stepAt === 0 ? 'land.dStart' : 'land.dNext');
    }
  };

  avancar.addEventListener('click', () => {
    if (locked || done) {
      stepAt = 0;
      attempts = 0;
      locked = false;
      done = false;
      input.value = '';
      input.disabled = false;
      input.removeAttribute('aria-invalid');
      $('#demo-confirmar').disabled = false;
      erro.textContent = '';
      tambor.innerHTML = '';
      map.route('demo', route, { active: true, progress: 0 });
      paint();
      return;
    }
    if (stepAt < 3) {
      stepAt += 1;
      if (stepAt === 3) drum();
      paint();
    }
  });

  const confirmar = () => {
    if (stepAt !== 3 || locked) return;
    const value = input.value.replace(/\D/g, '');
    input.value = value;
    if (value === DEMO_CODE) {
      input.removeAttribute('aria-invalid');
      erro.textContent = '';
      done = true;
      stepAt = 4;
      map.trail('demo', 1);
      paint();
      return;
    }
    attempts += 1;
    input.setAttribute('aria-invalid', 'true');
    if (attempts >= 3) {
      locked = true;
      input.disabled = true;
      $('#demo-confirmar').disabled = true;
      paint();
      return;
    }
    erro.textContent = t('land.dErr', { n: attempts });
  };
  $('#demo-confirmar').addEventListener('click', confirmar);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      confirmar();
    }
  });
  $('#demo-confirmar').textContent = t('land.dTryBtn');
  paint();
}

/** FAQ com disclosure próprio (sem <details>): botão + painel com altura animada. */
function faq() {
  const items = [
    ['land.fq1q', 'land.fq1a'],
    ['land.fq2q', 'land.fq2a'],
    ['land.fq3q', 'land.fq3a'],
    ['land.fq4q', 'land.fq4a'],
  ];
  const host = $('#faq-lista');
  host.innerHTML = items
    .map(
      ([q, a], i) => `
    <div class="faq__item chapa" style="--d: ${i * 60}ms">
      <button type="button" aria-expanded="false" aria-controls="faq-p${i}" id="faq-b${i}">
        <span>${t(q)}</span>${icon('baixo')}
      </button>
      <div class="faq__painel" id="faq-p${i}" role="region" aria-labelledby="faq-b${i}" hidden>
        <p>${t(a)}</p>
      </div>
    </div>`,
    )
    .join('');
  host.querySelectorAll('.faq__item').forEach((item) => {
    const button = item.querySelector('button');
    const panel = item.querySelector('.faq__painel');
    button.addEventListener('click', () => {
      const open = button.getAttribute('aria-expanded') === 'true';
      button.setAttribute('aria-expanded', String(!open));
      panel.hidden = open;
      item.classList.toggle('aberto', !open);
    });
  });
}

function reveal() {
  const items = document.querySelectorAll('.revela');
  if (reduce || !('IntersectionObserver' in window))
    return items.forEach((i) => i.classList.add('on'));
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.add('on');
        io.unobserve(e.target);
      }
    },
    { threshold: 0.2 },
  );
  items.forEach((i) => io.observe(i));
}

async function start() {
  boot();
  const city = await loadCity();
  demo(city);
  faq();
  reveal();
  ['pino', 'olho', 'cadeado', 'relogio'].forEach((n, i) => ($(`#i${i + 1}`).innerHTML = icon(n)));
  langSwitch($('#idioma'), setLang, lang, LANGS);
}

document.addEventListener('DOMContentLoaded', start);
