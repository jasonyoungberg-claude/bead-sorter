import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  build: { outDir: 'dist', target: 'es2020', assetsInlineLimit: 0 },
  test: { include: ['tests/unit/**/*.test.js'], environment: 'node' },
});
