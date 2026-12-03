import { defineConfig } from 'vite';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const git = (args, fallback) => {
  try { return execSync(`git ${args}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return fallback; }
};

// Build metadata baked into the app (src/platform/build-info.js). CI sets BUILD_CHANNEL; the rest comes from git.
// The build number is the commit count, so it only grows on main; the Android versionCode uses the same number.
const buildInfo = {
  version: pkg.version,
  build: Number(process.env.BUILD_NUMBER || git('rev-list --count HEAD', '0')),
  commit: process.env.BUILD_COMMIT || git('rev-parse --short HEAD', 'dev'),
  channel: process.env.BUILD_CHANNEL || 'dev', // 'main', 'pr-<n>' or 'dev'
  updateUrl: process.env.BUILD_UPDATE_URL ?? 'https://jasonyoungberg-claude.github.io/bead-sorter/apk/version.json',
};

export default defineConfig({
  base: './',
  define: { __BUILD_INFO__: JSON.stringify(buildInfo) },
  build: { outDir: 'dist', target: 'es2020', assetsInlineLimit: 0 },
  test: { include: ['tests/unit/**/*.test.js'], environment: 'node' },
});
