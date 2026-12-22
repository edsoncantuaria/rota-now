/* Writes the README images (docs/assets), the flow GIF and the social preview (og.png). */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { enrolWithOrder } from './courier-demo.mjs';
import { BASE_URL, DEMO, prepare, startServer } from './server.mjs';

const OUT = 'docs/assets';
const LOCALES = ['en-US', 'pt-BR', 'es-ES'];
const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const suffix = (locale) => (locale === 'pt-BR' ? 'pt-BR' : locale.slice(0, 2));

async function open(browser, locale, viewport) {
  const context = await browser.newContext({ locale, viewport, reducedMotion: 'reduce' });
  return { context, page: await context.newPage() };
}

async function shoot(page, path, name) {
  if (path) await page.goto(BASE_URL + path);
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/${name}.png` });
}

async function surfaces(browser, locale) {
  const { context, page } = await open(browser, locale, DESKTOP);
  await shoot(page, '/', `landing-${suffix(locale)}`);
  await context.request.post(`${BASE_URL}/api/auth/login`, { data: DEMO });
  await shoot(page, '/painel.html', `board-${suffix(locale)}`);
  await shoot(page, '/historico.html', `history-${suffix(locale)}`);
  await context.close();
}

/** The courier invite works once, so each language gets a fresh database. */
async function courier(browser, locale) {
  const dispatcher = await browser.newContext();
  const { context, page } = await open(browser, locale, PHONE);
  await enrolWithOrder(page, dispatcher);
  await page.click('#picked');
  await page.waitForSelector('#arrived');
  await shoot(page, null, `courier-${suffix(locale)}`);
  await context.close();
  await dispatcher.close();
}

/** Frames of the real flow: queue, courier choice, assigned order, replay, receipt. */
async function flow(browser, frames) {
  const { context, page } = await open(browser, 'en-US', { width: 1280, height: 800 });
  let count = 0;
  const frame = async () => {
    await page.waitForTimeout(700);
    count += 1;
    await page.screenshot({ path: join(frames, `${String(count).padStart(2, '0')}.png`) });
  };
  await context.request.post(`${BASE_URL}/api/auth/login`, { data: DEMO });
  await page.goto(`${BASE_URL}/painel.html`);
  await frame();
  await page.locator('#lista .pedido', { hasText: 'R-2044' }).click();
  await frame();
  await page.getByRole('button', { name: 'Assign courier' }).click();
  await frame();
  await page
    .locator('.modal')
    .getByRole('button', { name: /^Assign/ })
    .click();
  await frame();
  await page.locator('#lista .pedido', { hasText: 'R-2041' }).click();
  await frame();
  await page.locator('#play').click(); // entra em Replay pelo play (as abas de modo so aparecem em Replay)
  await frame();
  await page.goto(`${BASE_URL}/historico.html`);
  await frame();
  await context.close();
}

function encodeGif(frames) {
  const filter =
    'scale=760:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse=dither=none';
  const input = ['-framerate', '0.6', '-i', join(frames, '%02d.png')];
  execFileSync('ffmpeg', ['-y', ...input, '-vf', filter, '-loop', '0', `${OUT}/preview.gif`], {
    stdio: 'ignore',
  });
}

async function socialPreview(browser) {
  const { context, page } = await open(browser, 'en-US', { width: 1280, height: 640 });
  const board = readFileSync(`${OUT}/board-en.png`).toString('base64');
  const font = readFileSync('public/fonts/geologica-latin-wght-normal.woff2').toString('base64');
  await page.setContent(`<style>
    @font-face{font-family:o;src:url(data:font/woff2;base64,${font})}
    body{margin:0;width:1280px;height:640px;overflow:hidden;background:#edf1f4;color:#16222b;font-family:o}
    h1{margin:40px 64px 0;font-size:40px;line-height:1.1;font-weight:600}
    p{margin:10px 64px 0;font-size:20px;color:#5c6b78}
    img{display:block;width:1152px;margin:28px 64px 0;border:1px solid #b9c4cd;border-radius:6px}
  </style><h1>Rodek</h1><p>The whole delivery shift on one board.</p>
  <img src="data:image/png;base64,${board}">`);
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'public/assets/og.png' });
  await context.close();
}

async function withServer(task) {
  prepare();
  const stop = await startServer();
  try {
    await task();
  } finally {
    stop();
  }
}

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const frames = mkdtempSync(join(tmpdir(), 'rodek-gif-'));
try {
  await withServer(async () => {
    for (const locale of LOCALES) await surfaces(browser, locale);
    await socialPreview(browser);
    await flow(browser, frames);
  });
  for (const locale of LOCALES) await withServer(() => courier(browser, locale));
  encodeGif(frames);
  writeFileSync(`${OUT}/hero.png`, readFileSync(`${OUT}/board-en.png`));
} finally {
  rmSync(frames, { recursive: true, force: true });
  await browser.close();
}
