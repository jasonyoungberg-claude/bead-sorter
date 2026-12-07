// Build metadata injected by Vite at build time (see vite.config.js): version, build number, commit, channel.
/* global __BUILD_INFO__ */

/** What vite.config.ts bakes into every build. siteUrl and native are missing when the source runs as is (tests). */
export interface BuildInfo {
  version: string;
  build: number;
  commit: string;
  /** 'main', 'pr-<n>' or 'dev'. */
  channel: string;
  updateUrl: string;
  siteUrl?: string;
  /** Native fingerprint (scripts/native-fingerprint.mjs): builds with the same one run on the same APK. */
  native?: string;
}

export const BUILD: BuildInfo = typeof __BUILD_INFO__ !== 'undefined' ? __BUILD_INFO__

  : { version: '0.0.0', build: 0, commit: 'dev', channel: 'dev', updateUrl: '' };

const pr = /^pr-(\d+)$/.exec(BUILD.channel);

/** e.g. "Version 1.0.0 · build 12 · a1b2c3d" (PR previews add "· PR #5"). */
export function versionLabel() {
  return `Version ${BUILD.version} · build ${BUILD.build}` + (pr ? ` · PR #${pr[1]}` : '') + ` · ${BUILD.commit}`;
}

/** PR previews share the github.io origin with the main site, so they keep their saves under separate names. */
export const STORAGE_SUFFIX = pr ? `-pr-${pr[1]}` : '';
