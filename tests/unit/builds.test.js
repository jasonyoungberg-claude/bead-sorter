import { describe, it, expect } from 'vitest';
import { BUILD } from '../../src/platform/build-info.js';
import { isCompatible, missingAssets, buildSwitchSupported } from '../../src/platform/builds.js';
import { nativeFingerprint } from '../../scripts/native-fingerprint.mjs';

describe('build switcher', () => {
  it('bakes the native fingerprint of this checkout into the build', () => {
    expect(BUILD.native).toMatch(/^[0-9a-f]{12}$/);
    expect(BUILD.native).toBe(nativeFingerprint());
    expect(buildSwitchSupported()).toBe(false); // Android app only
  });

  it('offers only builds with the same native fingerprint', () => {
    expect(isCompatible({ native: BUILD.native })).toBe(true);
    expect(isCompatible({ native: 'ffffffffffff' })).toBe(false);
    expect(isCompatible({})).toBe(false); // previews built before the switcher existed
    expect(isCompatible(null)).toBe(false);
  });

  it('spots an index.html whose assets are missing from the file list', () => {
    const html = `<link rel="icon" href="icon.svg"><script type="module" src="./assets/index-A1.js"></script>
      <link rel="stylesheet" href="./assets/index-B2.css"><a href="https://example.com/x">x</a><a href="#top">top</a>`;
    expect(missingAssets(html, ['index.html', 'icon.svg', 'assets/index-A1.js', 'assets/index-B2.css'])).toEqual([]);
    expect(missingAssets(html, ['index.html', 'icon.svg', 'assets/index-OLD.js', 'assets/index-B2.css']))
      .toEqual(['assets/index-A1.js']);
  });
});
