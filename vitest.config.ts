import { defineConfig } from 'vitest/config';

export default defineConfig({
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
