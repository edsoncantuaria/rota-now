import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/index';
import { call, createTestApp, ORIGIN, type TestApp } from '../helpers/app';

const METHODS = ['get', 'post', 'delete', 'put', 'patch'];
const UNDOCUMENTED = new Set(['get /robots.txt', 'get /sitemap.xml', 'get /*']);

function documented(): string[] {
  const found: string[] = [];
  let path = '';
  for (const line of readFileSync('openapi.yaml', 'utf8').split('\n')) {
    const asPath = /^ {2}(\/\S*):$/.exec(line);
    const asMethod = /^ {4}(\w+):/.exec(line);
    if (asPath?.[1]) path = asPath[1].replace(/\{(\w+)\}/g, ':$1');
    else if (path && asMethod?.[1] && METHODS.includes(asMethod[1]))
      found.push(`${asMethod[1]} ${path}`);
  }
  return found.sort();
}

function served(): string[] {
  const routes = app.routes
    .filter((r) => r.method !== 'ALL')
    .map((r) => `${r.method.toLowerCase()} ${r.path.replace(/(?<=.)\/$/, '')}`);
  return [...new Set(routes)].filter((r) => !UNDOCUMENTED.has(r)).sort();
}

describe('HTTP contract', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.dispose());

  it('documents every route in openapi.yaml, and nothing else', () => {
    expect(documented()).toEqual(served());
  });

  it('answers the health check without a session', async () => {
    expect((await call(t, 'GET', '/health')).status).toBe(200);
  });

  it('builds the sitemap and robots addresses from APP_URL', async () => {
    expect((await call(t, 'GET', '/sitemap.xml')).text).toContain(`<loc>${ORIGIN}/</loc>`);
    expect((await call(t, 'GET', '/robots.txt')).text).toContain(`Sitemap: ${ORIGIN}/sitemap.xml`);
  });
});
