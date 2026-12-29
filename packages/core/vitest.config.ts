import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    // Run in Node environment (no browser globals needed)
    environment: 'node',

    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/index.ts'],
      thresholds: {
        statements: 80,
        functions: 80,
        branches: 70,
        lines: 80,
      },
    },
  },
});
