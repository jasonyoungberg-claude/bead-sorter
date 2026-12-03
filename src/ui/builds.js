// Build switcher UI (Android app only): the "Pull request builds" list opened from Settings, and the menu bar shown
// while a PR build runs. Downloading and switching live in platform/builds.js. Also the "PR saves" row in Settings
// (any PR build, web previews too) that throws away the PR's saves so they are copied from the real ones again.
import { App } from '@capacitor/app';
import { $, toast } from './dom.js';
import { closeSettings, forgetSettings } from './settings.js';
import { BUILD, STORAGE_SUFFIX } from '../platform/build-info.js';
import { store } from '../platform/storage.js';
import { buildSwitchSupported, isCompatible, listPreviews, runningDownload, switchToPreview, switchToMain,
  confirmBuild, savedMain, installedBuild } from '../platform/builds.js';

const prNumber = Number((/^pr-(\d+)$/.exec(BUILD.channel) || [])[1]) || 0;
let running = false; // true while this is a downloaded PR build (not main, not the APK's own build)
let busy = false;

export const isBuildsOpen = () => $('builds').classList.contains('show');
export const closeBuilds = () => $('builds').classList.remove('show');

const isRunningPreview = (p) => running && p.number === prNumber && String(p.sha || '').startsWith(BUILD.commit);

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function item(title, detail, tag, onClick) {
  const b = el('button', 'build-item');
  b.append(el('span', 'build-title', title));
  if (tag) b.append(el('span', 'build-tag', tag));
  if (detail) b.append(el('small', null, detail));
  if (onClick) b.addEventListener('click', onClick); else b.disabled = true;
  return b;
}

async function run(label, fn) {
  if (busy) return;
  busy = true;
  try {
    await fn();
    toast(`Starting ${label}…`, 3000);
  } catch (e) {
    toast(`Couldn't switch: ${e.message || e}`, 4500);
  } finally { busy = false; }
}

const toMain = () => run('the main version', switchToMain);
const toPreview = (n) => run(`PR #${n}`, () =>
  switchToPreview(n, (done, total) => toast(`Downloading PR #${n}… ${done}/${total}`, 60000)));

async function render() {
  const list = $('buildList');
  list.replaceChildren(el('p', 'small', 'Loading…'));
  let previews = null;
  try { previews = await listPreviews(); } catch {}
  // Main: the newest main update downloaded for this APK, or the APK's own build (BUILD when main is running).
  const main = running ? await savedMain() : BUILD;
  const mainDetail = main ? `${main.version} · build ${main.build}` : `build ${await installedBuild()}`;

  const rows = [item('Main version', mainDetail, running ? '' : 'Running', running ? toMain : null)];
  for (const p of previews || []) {
    const detail = [p.branch, String(p.sha || '').slice(0, 7), p.updated].filter(Boolean).join(' · ');
    const title = `PR #${p.number}${p.title ? ' ' + p.title : ''}`;
    if (!isCompatible(p.build)) rows.push(item(title, detail, p.build ? 'Needs a new APK' : 'Preview too old', null));
    else if (isRunningPreview(p)) rows.push(item(title, detail, 'Running', null));
    else rows.push(item(title, detail, running && p.number === prNumber ? 'Newer build' : '', () => toPreview(p.number)));
  }
  if (!previews) rows.push(el('p', 'small', "Couldn't load the pull requests. Check the connection and try again."));
  else if (!previews.length) rows.push(el('p', 'small', 'No open pull requests.'));
  list.replaceChildren(...rows);
}

function openBuilds() {
  closeSettings();
  $('builds').classList.add('show');
  render();
}

/** Menu bar while a PR build runs: says which one, and whether the PR has moved on. */
async function refreshBar() {
  $('buildBar').classList.toggle('show', running);
  if (!running) return;
  $('buildText').textContent = `Testing PR #${prNumber} (${BUILD.commit})`;
  try {
    const p = (await listPreviews()).find((x) => x.number === prNumber);
    if (!p) $('buildText').textContent = `Testing PR #${prNumber}, which is closed`;
    else if (!isRunningPreview(p)) $('buildText').textContent = `Testing PR #${prNumber}: a newer build is available`;
    else $('buildText').textContent = `Testing PR #${prNumber}: ${p.title || BUILD.commit}`;
  } catch { /* offline: keep the plain label */ }
}

/** "Copy again": first tap asks, second tap within 4 s deletes this PR build's saves and settings and reloads. */
function initPrSaves() {
  if (!STORAGE_SUFFIX) return;
  const btn = $('prSavesReset');
  let armed = 0;
  $('prSavesRow').classList.add('show');
  btn.addEventListener('click', async () => {
    if (!armed) {
      btn.textContent = 'Tap again to replace';
      armed = setTimeout(() => { armed = 0; btn.textContent = 'Copy again'; }, 4000);
      return;
    }
    clearTimeout(armed);
    btn.disabled = true;
    forgetSettings();
    await store.resetCopy();
    location.reload();
  });
}

/** Call after the library has loaded: confirms this build boots, then shows the switcher where it is supported. */
export async function initBuilds() {
  initPrSaves();
  running = !!(await runningDownload()) && BUILD.channel !== 'main';
  await confirmBuild();
  if (!buildSwitchSupported()) return;
  $('buildsRow').classList.add('show');
  $('buildsBtn').addEventListener('click', openBuilds);
  $('buildBarBtn').addEventListener('click', openBuilds);
  $('buildsClose').addEventListener('click', closeBuilds);
  $('builds').addEventListener('click', (e) => { if (e.target.id === 'builds') closeBuilds(); });
  App.addListener('resume', refreshBar);
  refreshBar();
}
