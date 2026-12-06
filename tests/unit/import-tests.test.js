// Test imports list (developer menu): every listed file is bundled, every bundled file is listed, names are unique.
import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync } from 'node:fs';
import { IMPORT_TESTS, importTestPath, importTestFileName } from '../../src/core/import-tests.js';

const PUB = new URL('../../public/', import.meta.url), SCRIPTS = new URL('../../scripts/import-tests/', import.meta.url);

describe('IMPORT_TESTS', () => {
  it('lists every bundled file once, and only bundled files', () => {
    const groups = readdirSync(new URL('import-tests/', PUB)).sort();
    expect(IMPORT_TESTS.map((g) => g.key).sort()).toEqual(groups);
    for (const g of IMPORT_TESTS) {
      const files = readdirSync(new URL(`import-tests/${g.key}/`, PUB)).sort();
      expect(g.files.map((f) => f.file).sort()).toEqual(files);
      for (const f of g.files) expect(existsSync(new URL(importTestPath(g, f), PUB))).toBe(true);
    }
  });

  it('names each picture once per group and keeps its extension', () => {
    for (const g of IMPORT_TESTS) {
      const names = g.files.map(importTestFileName);
      expect(new Set(names).size).toBe(names.length);
      g.files.forEach((f, k) => expect(names[k].split('.').pop()).toBe(f.file.split('.').pop()));
      for (const f of g.files) expect(f.note.length).toBeGreaterThan(0);
    }
  });

  it('names the script that makes each group', () => {
    for (const g of IMPORT_TESTS) expect(existsSync(new URL(g.script, SCRIPTS))).toBe(true);
  });
});
