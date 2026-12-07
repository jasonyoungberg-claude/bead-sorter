import { describe, it, expect } from 'vitest';
import { BUILD, versionLabel, STORAGE_SUFFIX } from '../../src/platform/build-info.ts';
import pkg from '../../package.json' with { type: 'json' };

describe('build info', () => {
  it('is injected by the Vite config', () => {
    expect(BUILD.version).toBe(pkg.version);
    expect(Number.isInteger(BUILD.build)).toBe(true);
    expect(BUILD.channel).toBe('dev');
  });

  it('labels the version and keeps main-site storage names outside PR previews', () => {
    expect(versionLabel()).toMatch(/^Version \d+\.\d+\.\d+ · build \d+ · \S+$/);
    expect(STORAGE_SUFFIX).toBe('');
  });
});
