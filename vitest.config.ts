import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    include: ['tests/**/*.test.{ts,tsx}'],
    environment: 'jsdom',
    globals: true,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/engines/**'],
      exclude: ['src/engines/**/types.ts', 'src/engines/**/*.d.ts'],
      thresholds: {
        statements: 90,
      },
    },
  },
});
