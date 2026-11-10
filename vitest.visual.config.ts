import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    setupFiles: ['tests/setup-hermetic.ts'],
    include: ['tests/visual/**/*.visual.ts'],
    testTimeout: 180_000,
    hookTimeout: 30_000,
    fileParallelism: false,
    pool: 'forks',
  },
});
