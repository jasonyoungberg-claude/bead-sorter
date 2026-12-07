/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import { execSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { nativeFingerprint } from './scripts/native-fingerprint.ts';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const git = (args: string, fallback: string) => {
  try { return execSync(`git ${args}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return fallback; }
};

// Build metadata baked into the app (src/platform/build-info.ts). CI sets BUILD_CHANNEL; the rest comes from git.
// The build number is the commit count, so it only grows on main; the Android versionCode uses the same number.
const buildInfo = {
  version: pkg.version,
  build: Number(process.env['BUILD_NUMBER'] || git('rev-list --count HEAD', '0')),
  commit: process.env['BUILD_COMMIT'] || git('rev-parse --short HEAD', 'dev'),
  channel: process.env['BUILD_CHANNEL'] || 'dev', // 'main', 'pr-<n>' or 'dev'
  updateUrl: process.env['BUILD_UPDATE_URL'] ?? 'https://jasonyoungberg-claude.github.io/bead-sorter/apk/version.json',
  siteUrl: process.env['BUILD_SITE_URL'] ?? 'https://jasonyoungberg-claude.github.io/bead-sorter/', // Pages: pr/index.json
  native: nativeFingerprint(), // builds with the same fingerprint run on the same APK (platform/builds.ts)
};

// Writes dist/build.json: the build info plus every file of the site, so the Android app can download a PR's web
// build from its Pages preview and run it (platform/builds.ts; listed in pr/index.json by scripts/pages-index.ts).
function buildManifest() {
  let out = 'dist';
  return {
    name: 'build-manifest',
    apply: 'build',
    configResolved(config: { build: { outDir: string } }) { out = config.build.outDir; },
    closeBundle() {
      const files: string[] = [];
      const walk = (dir: string): void => readdirSync(dir, { withFileTypes: true }).forEach((e) => e.isDirectory()
        ? walk(join(dir, e.name)) : files.push(relative(out, join(dir, e.name)).split('\\').join('/')));
      walk(out);
      writeFileSync(join(out, 'build.json'), JSON.stringify({ ...buildInfo, files: files.filter((f) => f !== 'build.json').sort() }));
    },
  };
}

export default defineConfig({
  base: './',
  define: { __BUILD_INFO__: JSON.stringify(buildInfo) },
  plugins: [buildManifest()],
  build: { outDir: 'dist', target: 'es2020', assetsInlineLimit: 0 },
  test: { include: ['tests/unit/**/*.test.ts'], environment: 'node' },
});
