// Test pictures (the Add images menu's third option, in developer mode): the bundled test pictures (core/import-tests.js)
// by group, with previews. Tapping one imports it like a picked file; Import all sends the group as one zip, so it
// opens the bulk view and lands in a folder of its name.
import { zipSync } from 'fflate';
import { $, toast } from './dom.js';
import { importFiles, closeAddMenu } from './import.js';
import { closeDev, devActive } from './dev.js';
import { closeSettings } from './settings.js';
import { IMPORT_TESTS, importTestPath, importTestFileName } from '../core/import-tests.js';
import { P } from '../play/state.js';
import { goMenu } from '../play/session.js';

export const isImportTestsOpen = () => $('impTests').classList.contains('show');
export const closeImportTests = () => $('impTests').classList.remove('show');

export function openImportTests() {
  closeAddMenu(); closeDev(); closeSettings();
  render();
  $('impTests').classList.add('show');
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

async function fetchFile(group, f) {
  const res = await fetch(importTestPath(group, f));
  if (!res.ok) throw new Error(`${f.file}: ${res.status}`);
  return new File([await res.blob()], importTestFileName(f), { type: res.headers.get('content-type') || '' });
}

/** Import `files` of `group` (all of them as one zip named after the group when `all`). */
async function run(group, files, all) {
  const review = !$('impTestsSkip').checked;
  closeImportTests();
  if (P.game) goMenu();
  let picked;
  try {
    const got = await Promise.all(files.map((f) => fetchFile(group, f)));
    if (all) {
      const entries = {};
      for (const f of got) entries[f.name] = [new Uint8Array(await f.arrayBuffer()), { level: 0 }];
      picked = [new File([zipSync(entries)], `${group.name}.zip`, { type: 'application/zip' })];
    } else picked = got;
  } catch (e) { toast(`Could not load the test picture (${e.message || e})`, 4000); return; }
  await importFiles(picked, { review });
}

function render() {
  const list = $('impTestList');
  list.replaceChildren();
  for (const g of IMPORT_TESTS) {
    const head = el('div', 'imp-test-head');
    head.append(el('h3', null, g.name));
    const all = el('button', 'btn', `Import all ${g.files.length}`);
    all.dataset.group = g.key;
    all.addEventListener('click', () => run(g, g.files, true));
    if (g.files.length > 1) head.append(all);
    list.append(head, el('p', 'small', g.note));
    for (const f of g.files) {
      const b = el('button', 'build-item imp-test-item'), img = el('img', 'imp-test-thumb'), text = el('span', 'imp-test-text');
      b.dataset.file = `${g.key}/${f.file}`;
      img.src = importTestPath(g, f); img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
      text.append(el('span', 'build-title', f.name), el('span', 'build-tag', f.file), el('small', null, f.note));
      b.append(img, text);
      b.addEventListener('click', () => run(g, [f], false));
      list.append(b);
    }
  }
}

export function initImportTests() {
  $('impTestsBtn').addEventListener('click', openImportTests);
  $('addBtn').addEventListener('click', () => { $('impTestsBtn').hidden = !devActive(); }); // before the menu shows
  $('impTestsClose').addEventListener('click', closeImportTests);
  $('impTests').addEventListener('click', (e) => { if (e.target.id === 'impTests') closeImportTests(); });
}
