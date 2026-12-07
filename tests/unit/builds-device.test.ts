// The Android build switcher against a fake device: in-memory app files, WebView server path and Pages site.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { BuildInfo } from '../../src/platform/build-info.ts';

const files = new Map<string, string>(); // path in app files → data
const web: { base: string | null; persisted: string | null } = { base: null, persisted: null };
const DATA = '/data/user/0/app/files/';
const err = (m: string) => Promise.reject(new Error(m));
const isDir = (path: string) => [...files.keys()].some((k) => k.startsWith(path + '/'));

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' },
  WebView: {
    getServerBasePath: async () => ({ path: web.base || 'public' }),
    setServerBasePath: async ({ path }: { path: string }) => { web.base = path; },
    setServerAssetPath: async () => { web.base = null; },
    persistServerBasePath: async () => { web.persisted = web.base; },
  },
}));
vi.mock('@capacitor/app', () => ({ App: { getInfo: async () => ({ build: '50' }) } }));
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Data: 'DATA' }, Encoding: { UTF8: 'utf8' },
  Filesystem: {
    writeFile: async ({ path, data }: { path: string; data: string }) => { files.set(path, data); },
    readFile: async ({ path }: { path: string }) => (files.has(path) ? { data: files.get(path) } : err('missing')),
    // Like the real plugin (ionfilesystem's resolveAsLocalFile): a folder's URI ends in '/'.
    getUri: async ({ path }: { path: string }) => ({ uri: 'file://' + DATA + path + (isDir(path) ? '/' : '') }),
    stat: async ({ path }: { path: string }) => ([...files.keys()].some((k) => k === path || k.startsWith(path + '/')) ? {} : err('missing')),
    rmdir: async ({ path }: { path: string }) => { for (const k of [...files.keys()]) if (k.startsWith(path + '/')) files.delete(k); },
    readdir: async ({ path }: { path: string }) => {
      const names = new Map<string, string>();
      for (const k of files.keys()) {
        if (!k.startsWith(path + '/')) continue;
        const rest = k.slice(path.length + 1).split('/');
        names.set(rest[0]!, rest.length > 1 ? 'directory' : 'file');
      }
      if (!names.size) return err('missing');
      return { files: [...names].map(([name, type]) => ({ name, type })) };
    },
  },
}));

const { BUILD } = await import('../../src/platform/build-info.ts');
const B = await import('../../src/platform/builds.ts');

// Pages: main and two PRs, each a build.json and its files.
const site = new Map<string, string>();
let online = true;
function publish(prefix: string, info: Partial<BuildInfo>) {
  const fl = ['index.html', 'assets/a.js'];
  site.set(prefix + 'build.json', JSON.stringify({ ...info, native: BUILD.native, files: fl }));
  site.set(prefix + 'index.html', '<script src="./assets/a.js"></script>');
  site.set(prefix + 'assets/a.js', `// ${info.commit}`);
}
let fetches = 0;
let hang = false; // the network never answers (airplane mode on some phones)
globalThis.fetch = (async (url: string, opts: RequestInit = {}) => {
  if (hang) {
    return new Promise((_, rej) => opts.signal!.addEventListener('abort', () => rej(new Error('aborted'))));
  }
  if (!online) throw new Error('offline');
  fetches++;
  const key = url.replace(BUILD.siteUrl!, '').replace(/[?&]t=\d+$/, '');
  const body = site.get(key);
  return { ok: body != null, status: body != null ? 200 : 404, json: async () => JSON.parse(body!),
    arrayBuffer: async () => new TextEncoder().encode(body).buffer };
}) as unknown as typeof fetch;
const ls = new Map<string, string>();
globalThis.localStorage = { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => ls.set(k, String(v)),
  removeItem: (k: string) => ls.delete(k) } as unknown as Storage;
const ss = new Map<string, string>();
globalThis.sessionStorage = { getItem: (k: string) => ss.get(k) ?? null, setItem: (k: string, v: string) => ss.set(k, String(v)),
  removeItem: (k: string) => ss.delete(k) } as unknown as Storage;

/** Restart the app: Capacitor serves the persisted path if that folder still exists (Bridge.java), and that build
 * boots. */
async function relaunch(build: Partial<BuildInfo>) {
  const dir = web.persisted && web.persisted.startsWith(DATA) ? web.persisted.slice(DATA.length).replace(/\/+$/, '') : '';
  web.base = dir && isDir(dir) ? web.persisted : null;
  Object.assign(BUILD, build);
  await B.confirmBuild();
}
const prFolders = () => [...new Set([...files.keys()].filter((k) => k.startsWith('pr-cache/'))
  .map((k) => k.split('/').slice(0, 3).join('/')))];

describe('build switcher on a device', () => {
  beforeEach(() => {
    files.clear(); ls.clear(); ss.clear(); site.clear(); Object.assign(web, { base: null, persisted: null });
    online = true; hang = false; fetches = 0;
    BUILD.siteUrl = 'https://example.com/bs/';
    publish('', { channel: 'main', build: 60, commit: 'm60', version: '1.0.0' });
    publish('pr/5/', { channel: 'pr-5', build: 61, commit: 'p5a', version: '1.0.0' });
    publish('pr/7/', { channel: 'pr-7', build: 62, commit: 'p7a', version: '1.0.0' });
  });

  it('keeps a main update across PR builds, relaunches and lost localStorage', async () => {
    Object.assign(BUILD, { channel: 'main', build: 50, commit: 'apk' });
    await B.installMain(await B.latestMain());
    await relaunch({ channel: 'main', build: 60, commit: 'm60' }); // nothing persisted yet: the update must boot
    expect(web.base).toBe(null);
    await B.installMain(await B.latestMain());
    const mainPath = web.base!;
    await B.confirmBuild();
    Object.assign(BUILD, { channel: 'main', build: 60, commit: 'm60' });
    await B.confirmBuild();
    expect(web.persisted).toBe(mainPath);

    await B.switchToPreview(5);
    Object.assign(BUILD, { channel: 'pr-5', build: 61, commit: 'p5a' });
    await B.confirmBuild(); // the PR build boots: main's update stays
    expect((await B.savedMain())!.path).toBe(mainPath);
    ls.clear(); // even without localStorage, main's update is found from its folder
    expect((await B.savedMain())!.path).toBe(mainPath);
    await B.switchToMain();
    expect(web.base).toBe(mainPath);

    await relaunch({ channel: 'main', build: 60, commit: 'm60' });
    expect(web.base).toBe(mainPath);
    expect(JSON.parse(ls.get('bs-main-build')!).path).toBe(mainPath);
  });

  it('keeps an update that older code opened with a trailing slash (it used to delete itself)', async () => {
    Object.assign(BUILD, { channel: 'main', build: 50, commit: 'apk' });
    await B.installMain(await B.latestMain());
    web.base += '/'; // the APK's own (older) code passed the plugin's folder URI on as it was
    const oldPath = web.base!;
    ls.set('bs-main-build', JSON.stringify({ path: oldPath, dir: B.dirOf(oldPath) + '/', build: 60, native: BUILD.native }));
    Object.assign(BUILD, { channel: 'main', build: 60, commit: 'm60' });
    await B.confirmBuild();
    expect(web.persisted).toBe(oldPath);
    expect(B.dirOf(oldPath)).toMatch(/^builds\/main-m60-[^/]+$/);
    expect(files.has(`${B.dirOf(oldPath)}/index.html`)).toBe(true); // the running update kept its files
    expect(await B.runningDownload()).toBe(oldPath.slice(0, -1));

    await relaunch({ channel: 'main', build: 60, commit: 'm60' });
    expect(web.base).toBe(oldPath); // Capacitor reopens the update
    expect((await B.savedMain())!.dir).toBe(B.dirOf(oldPath));
    for (let i = 0; i < 3; i++) await relaunch({ channel: 'main', build: 60, commit: 'm60' });
    expect(web.base).toBe(oldPath);
  });

  it("reopens the saved update when Android starts the APK's own build, but not a broken one", async () => {
    Object.assign(BUILD, { channel: 'main', build: 50, commit: 'apk' });
    await B.installMain(await B.latestMain());
    const mainPath = web.base!;
    Object.assign(BUILD, { channel: 'main', build: 60, commit: 'm60' });
    await B.confirmBuild();

    web.base = null; // Android starts the APK's own build anyway
    Object.assign(BUILD, { channel: 'main', build: 50, commit: 'apk' });
    expect(await B.resumeSavedMain()).toBe(true);
    expect(web.base).toBe(mainPath);
    Object.assign(BUILD, { channel: 'main', build: 60, commit: 'm60' });
    expect(await B.resumeSavedMain()).toBe(false); // the update itself boots normally
    await B.confirmBuild();
    expect(B.startupReport()).toEqual({ restored: 60, error: '' });

    web.base = null; // again, and this time the update never confirms
    Object.assign(BUILD, { channel: 'main', build: 50, commit: 'apk' });
    expect(await B.resumeSavedMain()).toBe(true);
    web.base = null;
    expect(await B.resumeSavedMain()).toBe(false); // not tried a second time
    await B.confirmBuild();
    expect(await B.savedMain())!.toBe(null);
    expect([...files.keys()].some((k) => k.startsWith('builds/'))).toBe(false);
  });

  it('caches PR builds until the PR changes, and opens them offline', async () => {
    Object.assign(BUILD, { channel: 'main', build: 50, commit: 'apk' });
    expect(await B.switchToPreview(5)).toEqual({ cached: false, offline: false });
    const first = web.base;
    Object.assign(BUILD, { channel: 'pr-5', build: 61, commit: 'p5a' });
    await B.confirmBuild();
    await B.switchToMain();
    await relaunch({ channel: 'main', build: 50, commit: 'apk' }); // the PR build survives the relaunch
    expect(prFolders()).toHaveLength(1);

    fetches = 0;
    expect(await B.switchToPreview(5)).toEqual({ cached: true, offline: false });
    expect(web.base).toBe(first);
    expect(fetches).toBe(1); // only build.json, to check the PR hasn't changed

    online = false;
    expect(await B.switchToPreview(5)).toEqual({ cached: true, offline: true });
    expect((await B.cachedPreviews()).map((p) => [p.number, p.commit])).toEqual([[5, 'p5a']]);
    await expect(B.switchToPreview(7)).rejects.toThrow();
    online = true;

    publish('pr/5/', { channel: 'pr-5', build: 63, commit: 'p5b', version: '1.0.0' }); // a new push
    expect(await B.switchToPreview(5)).toEqual({ cached: false, offline: false });
    expect(web.base).not.toBe(first);
    await B.switchToPreview(7);
    await relaunch({ channel: 'main', build: 50, commit: 'apk' });
    expect((await B.cachedPreviews()).map((p) => [p.number, p.commit]).sort()).toEqual([[5, 'p5b'], [7, 'p7a']]);
    expect(prFolders()).toHaveLength(2); // PR #5's old build is gone

    await B.forgetClosedPreviews([7]); // PR #5 closed
    expect((await B.cachedPreviews()).map((p) => p.number)).toEqual([7]);
  });

  it('cancels a download that hangs, leaving nothing behind', async () => {
    Object.assign(BUILD, { channel: 'main', build: 50, commit: 'apk' });
    hang = true;
    const ctl = new AbortController();
    const p = B.switchToPreview(5, { signal: ctl.signal });
    await new Promise((r) => setTimeout(r, 5));
    ctl.abort();
    await expect(p).rejects.toMatchObject({ name: 'Cancelled' });
    expect(web.base).toBe(null);
    expect(prFolders()).toHaveLength(0);
  });

  it("never serves a folder whose files are gone (Capacitor's ERR_CONNECTION_REFUSED)", async () => {
    Object.assign(BUILD, { channel: 'main', build: 50, commit: 'apk' });
    await B.installMain(await B.latestMain());
    const mainPath = web.base!;
    Object.assign(BUILD, { channel: 'main', build: 60, commit: 'm60' });
    await B.confirmBuild();
    await B.switchToPreview(5);
    const prDir = B.dirOf(web.base!);

    files.delete(`${prDir}/index.html`); // the running PR build lost its files
    globalThis.location = { reload: vi.fn() } as unknown as Location;
    await B.reloadApp();
    expect(location.reload).not.toHaveBeenCalled();
    expect(web.base).toBe(mainPath); // back to main instead of "Webpage not available"

    fetches = 0;
    await B.switchToPreview(5); // the broken cached copy is downloaded again
    expect(fetches).toBeGreaterThan(1);
    expect(await B.reloadApp()).toBe(undefined);
    expect(location.reload).toHaveBeenCalledTimes(1);

    files.delete(`${B.dirOf(mainPath)}/index.html`); // main's update lost its files: the APK's own build
    expect(await B.savedMain())!.toBe(null);
    await B.switchToMain();
    expect(web.base).toBe(null);
  });
});
