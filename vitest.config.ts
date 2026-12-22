import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

/** Vitest loads the SQL text modules that Wrangler bundles through its Text rule. */
const sqlText = {
  name: 'sql-text',
  enforce: 'pre' as const,
  load(id: string) {
    if (id.endsWith('.sql')) {
      return `export default ${JSON.stringify(readFileSync(id, 'utf8'))};`;
    }
    return null;
  },
};

export default defineConfig({
  plugins: [sqlText],
  resolve: {
    alias: [
      {
        find: 'cloudflare:workers',
        replacement: new URL('./test/helpers/cloudflare-workers.ts', import.meta.url).pathname,
      },
      {
        find: 'cloudflare:sockets',
        replacement: new URL('./test/helpers/cloudflare-sockets.ts', import.meta.url).pathname,
      },
    ],
  },
  test: {
    include: ['test/unit/**/*.test.ts', 'test/integration/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
