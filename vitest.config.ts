import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: 120_000,
    hookTimeout: 30_000,
    fileParallelism: false,
    pool: 'forks',
    server: {
      deps: {
        external: ['node:sqlite', 'sqlite'],
      },
    },
  },
  ssr: {
    external: ['node:sqlite', 'sqlite'],
  },
});
