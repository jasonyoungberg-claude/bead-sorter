// Build switcher UI: the "Pull request builds" list opened from the developer menu, and the menu bar shown while a
// PR build runs in the Android app. In the app a PR runs in place (platform/builds.ts does the downloading and
// switching, and keeps downloaded PR builds so they open again without a download, also offline); on the web, picking
// one opens its preview page.
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { $, toast } from './dom.ts';
import { closeSettings } from './settings.ts';
import { withBusy } from './busy.ts';
import { BUILD } from '../platform/build-info.ts';
import { buildSwitchSupported, isCompatible, listPreviews, runningDownload, switchToPreview, switchToMain,
  confirmBuild, savedMain, installedBuild, cachedPreviews, forgetClosedPreviews, startupReport,
} from '../platform/builds.ts';
import type { Preview } from '../platform/builds.ts';
import type { Progress } from './busy.ts';

const prNumber = Number((/^pr-(\d+)$/.exec(BUILD.channel) || [])[1]) || 0;
let running = false; // true while this is a downloaded PR build (not main, not the APK's own build)

export const isBuildsOpen = () => $('builds').classList.contains('show');
export const closeBuilds = () => $('builds').classList.remove('show');

const web = !Capacitor.isNativePlatform();
const isRunningPreview = (p: Preview) => (running || web) && p.number === prNumber && String(p.sha || '').startsWith(BUILD.commit);
/** Web: the main site or a PR's preview page. */
const pageOf = (n: number) => new URL(n ? `pr/${n}/` : './', BUILD.siteUrl).href;
const goTo = (n: number) => () => { location.href = pageOf(n); };

/** Whether this build can list pull request builds: the web, and the Android app where switching is supported. */
export const buildsAvailable = () => !!BUILD.siteUrl && (web || buildSwitchSupported());

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string | null, text?: string | null) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function item(title: string, detail: string, tag: string, onClick: (() => void) | null) {
  const b = el('button', 'build-item');
  b.append(el('span', 'build-title', title));
  if (tag) b.append(el('span', 'build-tag', tag));
  if (detail) b.append(el('small', null, detail));
  if (onClick) b.addEventListener('click', onClick); else b.disabled = true;
  return b;
}

/** Switch builds behind the download lock (Cancel stops it); the lock stays up until the app reloads. */
async function run(label: string, fn: (signal: AbortSignal, progress: Progress) => Promise<unknown>) {
  try {
    await withBusy(`Starting ${label}`, fn, () => true);
  } catch (e) {
    if (e && (e as Error).name === 'Cancelled') toast('Cancelled', 1800);
    else toast(`Couldn't switch: ${(e && (e as Error).message) || e}`, 4500);
  }
}

const toMain = () => run('the main version', async (_signal, progress) => {
  progress('Switching…');
  await switchToMain();
});
const toPreview = (p: { number: number; title: string; branch: string }) => run(`PR #${p.number}`, (signal, progress) => {
  progress('Checking for a newer build…');
  return switchToPreview(p.number, { signal, about: { title: p.title, branch: p.branch },
    onProgress: (done, total) => progress(`Downloading… ${done} of ${total} files`, done, total) });
});
const prTitle = (p: { number: number; title: string }) => `PR #${p.number}${p.title ? ' ' + p.title : ''}`;

let renders = 0; // a newer render() replaces an older one that is still waiting for the network

async function render() {
  const list = $('buildList'), id = ++renders;
  if (web) {
    list.replaceChildren(el('p', 'small', 'Loading…'));
    let previews: Preview[] | null = null;
    try { previews = await listPreviews(); } catch {}
    if (id === renders) renderWeb(list, previews);
    return;
  }
  // The app: what is on the device right away (main, saved PR builds), then the open PRs once they load.
  await renderApp(list, null, true, id);
  let previews: Preview[] | null = null;
  try { previews = await listPreviews(); } catch {}
  await renderApp(list, previews, false, id);
}

async function renderApp(list: HTMLElement, previews: Preview[] | null, loading: boolean, id: number) {
  const cached = new Map((await cachedPreviews().catch(() => [])).map((c) => [c.number, c]));
  if (previews) forgetClosedPreviews(previews.map((p) => p.number)).catch(() => {});
  // Main: the newest main update downloaded for this APK, or the APK's own build (BUILD when main is running).
  const main = running ? await savedMain() : BUILD;
  const mainDetail = main ? `${main.version} · build ${main.build}` : `build ${await installedBuild()}`;

  const rows: HTMLElement[] = [item('Main version', mainDetail, running ? '' : 'Running', running ? toMain : null)];
  for (const p of previews || []) {
    const detail = [p.branch, String(p.sha || '').slice(0, 7), p.updated].filter(Boolean).join(' · ');
    const title = prTitle(p), saved = cached.get(p.number);
    if (!isCompatible(p.build)) rows.push(item(title, detail, p.build ? 'Needs a new APK' : 'Preview too old', null));
    else if (isRunningPreview(p)) rows.push(item(title, detail, 'Running', null));
    else if (running && p.number === prNumber) rows.push(item(title, detail, 'Newer build', () => toPreview(p)));
    else rows.push(item(title, detail, saved && saved.commit === p.build!.commit ? 'Saved' : '', () => toPreview(p)));
  }
  if (!previews) {
    // Loading, or offline: the PR builds saved on this device still open.
    for (const c of cached.values()) {
      const here = running && c.number === prNumber && c.commit === BUILD.commit;
      const detail = [c.branch, c.commit, 'saved on this device'].filter(Boolean).join(' · ');
      rows.push(item(prTitle(c), detail, here ? 'Running' : 'Saved', here ? null : () => toPreview(c)));
    }
    rows.push(el('p', 'small', loading ? 'Loading the open pull requests…'
      : cached.size ? "Couldn't load the pull requests, so only the saved builds are listed."
        : "Couldn't load the pull requests. Check the connection and try again."));
  }
  else if (!previews.length) rows.push(el('p', 'small', 'No open pull requests.'));
  rows.push(el('p', 'small', await statusText()));
  if (id === renders) list.replaceChildren(...rows);
}

/** Which build the app is running and how it got there, to tell what happened at startup. */
async function statusText() {
  const { restored, error } = startupReport();
  const download = !!(await runningDownload());
  let text = running ? `Running PR #${prNumber} (build ${BUILD.build}).`
    : download ? `Running the downloaded main update (build ${BUILD.build}).`
      : `Running the APK's own build (${BUILD.build}).`;
  if (restored && download && !running) {
    text += " Android opened the APK's own build at startup, so the app switched to the update.";
  }
  if (error) text += ` Last startup error: ${error}`;
  return text;
}

/** Web: every row opens that version's page. */
function renderWeb(list: HTMLElement, previews: Preview[] | null) {
  const onMain = BUILD.channel === 'main';
  const rows: HTMLElement[] = [item('Main version', 'The released game', onMain ? 'Running' : '', onMain ? null : goTo(0))];
  for (const p of previews || []) {
    const detail = [p.branch, String(p.sha || '').slice(0, 7), p.updated].filter(Boolean).join(' · ');
    const here = p.number === prNumber;
    rows.push(item(`PR #${p.number}${p.title ? ' ' + p.title : ''}`, detail, here ? 'Running' : '', here ? null : goTo(p.number)));
  }
  if (!previews) rows.push(el('p', 'small', "Couldn't load the pull requests. Check the connection and try again."));
  else if (!previews.length) rows.push(el('p', 'small', 'No open pull requests.'));
  list.replaceChildren(...rows);
}

/** Open the list (from the developer menu). */
export function openBuilds() {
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

/** Call after the library has loaded: confirms this build boots, then wires the list and the PR bar. */
export async function initBuilds() {
  running = !!(await runningDownload()) && BUILD.channel !== 'main';
  await confirmBuild();
  $('buildsClose').addEventListener('click', closeBuilds);
  $('builds').addEventListener('click', (e) => { if ((e.target as Element).id === 'builds') closeBuilds(); });
  if (!buildSwitchSupported()) return;
  $('buildBarBtn').addEventListener('click', openBuilds);
  App.addListener('resume', refreshBar);
  refreshBar();
}
