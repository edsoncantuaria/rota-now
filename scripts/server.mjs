/* Starts a throw-away local Worker (fresh D1, demo data) for screenshots and end-to-end tests. */
import { spawn, execSync } from 'node:child_process';

export const BASE_URL = 'http://127.0.0.1:8862';
const STATE = '.wrangler/e2e';
/** Seeded demonstration account (src/seed/demo.ts). Local use only. */
export const DEMO = { email: 'demo@rodek.test', password: 'demo-rodek-2026' };

export function prepare() {
  execSync('npm run --silent e2e:prepare', { stdio: 'pipe' });
}

/** Resolves once /api/health answers. Returns a function that stops the Worker. */
export async function startServer(vars = []) {
  const busy = await fetch(`${BASE_URL}/api/health`).then(
    () => true,
    () => false,
  );
  if (busy) throw new Error(`${BASE_URL} is already in use`);
  const args = ['wrangler', 'dev', '--local', '--port', '8862', '--persist-to', STATE, ...vars];
  const child = spawn('npx', args, { stdio: 'ignore', detached: true });
  const stop = () => {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      // Already gone.
    }
  };
  for (let i = 0; i < 120; i += 1) {
    const ok = await fetch(`${BASE_URL}/api/health`).then(
      (r) => r.ok,
      () => false,
    );
    if (ok) return stop;
    await new Promise((r) => setTimeout(r, 500));
  }
  stop();
  throw new Error('the local worker did not start');
}
