import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: { __BUILD_TARGET__: JSON.stringify('store') },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
