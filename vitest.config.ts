import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: { __BUILD_TARGET__: JSON.stringify('store') },
  resolve: {
    alias: {
      '#full-adapters': fileURLToPath(new URL('./src/adapters/empty-full-adapters.ts', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
