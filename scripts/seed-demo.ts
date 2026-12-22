import { getPlatformProxy } from 'wrangler';
import { getDb } from '../src/db/client';
import { DEMO_INVITE, seedDemo } from '../src/seed/demo';

/** Fills the local D1 (the one `wrangler dev --local` uses) with the demo business. */
const proxy = await getPlatformProxy<{ DB: D1Database }>({
  configPath: 'wrangler.toml',
  persist: process.env.ROTANOW_PERSIST_TO ? { path: process.env.ROTANOW_PERSIST_TO } : true,
});
try {
  const result = await seedDemo(getDb(proxy.env.DB));
  process.stdout.write(
    `Demo business ready.\n  e-mail:   ${result.email}\n  password: ${result.password}\n  courier app invite: ${DEMO_INVITE}\n`,
  );
} finally {
  await proxy.dispose();
}
