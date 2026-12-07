// Writes pr/index.html on the gh-pages site: a list of PR previews (from each pr/<n>/preview.json) and the APK.
// Also writes pr/index.json, the same list for the Android app's build switcher (src/platform/builds.ts).
// Usage: node scripts/pages-index.ts <site-dir>
import { readdirSync, readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const site = process.argv[2] || '.';
const prDir = join(site, 'pr');
const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const esc = (s: unknown) => String(s).replace(/[&<>"]/g, (c) => ESC[c] ?? c);

const previews = existsSync(prDir) ? readdirSync(prDir).filter((d) => /^\d+$/.test(d)).map((d) => {
  try { return JSON.parse(readFileSync(join(prDir, d, 'preview.json'), 'utf8')); } catch { return { number: Number(d) }; }
}).sort((a, b) => b.number - a.number) : [];

let apk = null;
try { apk = JSON.parse(readFileSync(join(site, 'apk', 'version.json'), 'utf8')); } catch {}

// PRs that rebuild the APK also publish a test APK at pr/<n>/apk/ (see android.yml).
const testApk = (n: number) => {
  try { return JSON.parse(readFileSync(join(prDir, String(n), 'apk', 'version.json'), 'utf8')); } catch { return null; }
};

const rows = previews.map((p) => {
  const t = testApk(p.number);
  return `<li><a href="${p.number}/">PR #${p.number}</a> ${esc(p.title || '')}
  ${t ? `· <a href="${p.number}/apk/${esc(t.apk)}">Test APK</a> (build ${esc(t.build)})` : ''}
  <small>${esc(p.branch || '')} · ${esc((p.sha || '').slice(0, 7))} · ${esc(p.updated || '')}</small></li>`;
}).join('\n');

mkdirSync(prDir, { recursive: true });
writeFileSync(join(prDir, 'index.html'), `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Bead Sorter previews</title>
<style>body{font:16px system-ui,sans-serif;background:#14161c;color:#eef0f6;margin:0 auto;max-width:640px;padding:24px}
a{color:#ff7a93}li{margin:10px 0}small{display:block;color:#9097a8}</style></head><body>
<h1>Bead Sorter</h1>
<p><a href="../">Play the latest version (main)</a></p>
${apk ? `<p><a href="../apk/${esc(apk.apk)}">Android APK ${esc(apk.version)} (build ${esc(apk.build)})</a></p>` : ''}
<h2>Open pull requests</h2>
${rows ? `<ul>${rows}</ul>` : '<p>No open pull requests.</p>'}
<p><small>Each preview starts with a copy of your saves from the main version, then keeps its own.</small></p>
</body></html>
`);

// For the app: each preview with its build info (from pr/<n>/build.json; no file list) and whether it has a test APK.
const readJSON = (...p: string[]) => { try { return JSON.parse(readFileSync(join(prDir, ...p), 'utf8')); } catch { return null; } };
writeFileSync(join(prDir, 'index.json'), JSON.stringify(previews.map((p) => {
  const { files, ...build } = readJSON(String(p.number), 'build.json') || {};
  return { ...p, build: files ? build : null, apk: existsSync(join(prDir, String(p.number), 'apk', 'version.json')) };
}), null, 1));
