// Regenerates public/js/icons.js from the lucide-static package (no CDN). Run: node scripts/icons.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const MAP = {
  busca: 'search',
  mais: 'plus',
  menu: 'ellipsis',
  play: 'play',
  pausa: 'pause',
  fechar: 'x',
  ok: 'check',
  seta: 'arrow-right',
  voltar: 'arrow-left',
  relogio: 'clock',
  bateria: 'battery-medium',
  semsinal: 'wifi-off',
  sinal: 'wifi',
  pino: 'map-pin',
  pessoa: 'user',
  zoommais: 'plus',
  zoommenos: 'minus',
  alvo: 'locate-fixed',
  alerta: 'triangle-alert',
  olho: 'eye',
  cadeado: 'lock',
  lista: 'list',
  info: 'info',
  imprimir: 'printer',
  copiar: 'copy',
  cima: 'chevron-up',
  baixo: 'chevron-down',
  telefone: 'phone',
  toque: 'pointer',
  mapa: 'map',
  mundo: 'globe',
  sair: 'log-out',
  camera: 'camera',
  baixar: 'download',
  colapsa: 'panel-left-close',
  expande: 'panel-left-open',
  navvivo: 'radio-tower',
  navhistorico: 'history',
  navequipe: 'users',
};

// Ícone próprio do produto: PackageCheck do lucide com o check desenhado em traço duplo e corpo
// arredondado — tratado na identidade (cor/espessura vêm do CSS do sistema, não do pacote).
const logo =
  '<path d="M11 21.7 4.3 17.9a2 2 0 0 1-1-1.7V7.8a2 2 0 0 1 1-1.7l6.7-3.8a2 2 0 0 1 2 0l6.7 3.8a2 2 0 0 1 1 1.7v8.4a2 2 0 0 1-1 1.7L13 21.7a2 2 0 0 1-2 0Z"/><path d="m15 10-4 4"/><path d="m11 14-2.5-2.5"/>';

const inner = {};
for (const [ours, theirs] of Object.entries(MAP)) {
  const svg = readFileSync(`node_modules/lucide-static/icons/${theirs}.svg`, 'utf8');
  inner[ours] = svg
    .replace(/^[\s\S]*?<svg[^>]*>/, '')
    .replace(/<\/svg>\s*$/, '')
    .trim();
}

const header =
  '/* Ícones gerados do pacote lucide-static (ISC): conjunto usado pelo produto, sem CDN.\n' +
  ' * "logo" é o ícone do produto (PackageCheck tratado). Regenerar: node scripts/icons.mjs */\n';

const body = Object.entries(inner)
  .map(([n, p]) => `  ${n}: ${JSON.stringify(p)},`)
  .join('\n');

const out =
  header +
  'const ICONS = {\n' +
  body +
  `\n  logo: ${JSON.stringify(logo)},\n};\n\n` +
  `export function icon(name, extra = '') {\n` +
  '  return `<svg class="ico${extra ? \' \' + extra : \'\'}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONS[name] ?? \'\'}</svg>`;\n' +
  '}\n\nexport const ICON_NAMES = Object.keys(ICONS);\n';

writeFileSync('public/js/icons.js', out);
process.stdout.write(`icons.js rewritten with ${Object.keys(inner).length + 1} icons\n`);
