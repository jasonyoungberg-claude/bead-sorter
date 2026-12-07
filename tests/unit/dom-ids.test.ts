// src/ui/dom-ids.ts must match index.html: run `node scripts/dom-ids.ts` after adding or removing an element id.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { domIdsSource } from '../../scripts/dom-ids.ts';

const read = (path: string) => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');

describe('dom-ids', () => {
  it('is up to date with index.html', () => {
    expect(read('src/ui/dom-ids.ts')).toBe(domIdsSource(read('index.html')));
  });

  it('lists ids with their tags', () => {
    expect(domIdsSource('<div id="a"></div><input type="text" id="b-c">')).toContain("  a: 'div';\n  'b-c': 'input';\n");
  });
});
