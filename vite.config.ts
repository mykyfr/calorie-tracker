import { defineConfig } from 'vitest/config';
import preact from '@preact/preset-vite';

// `base` will be set to '/<repo-name>/' when we deploy to GitHub Pages (stage 5).
export default defineConfig({
  plugins: [preact()],
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
