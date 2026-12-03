// Fingerprint of everything that ends up native in the Android APK: tracked android/ files, capacitor.config.json
// and the versions of the Capacitor packages. Two builds with the same fingerprint run on the same installed app, so
// the app can switch to a PR's web build without a new APK (src/platform/builds.js). Used by vite.config.js.
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

/** Short hex hash, or '' when git is unavailable (then the app offers no build switching). */
export function nativeFingerprint(root = process.cwd()) {
  try {
    // Blob hashes of tracked files: the content, independent of checkout time or depth.
    const files = execSync('git ls-files -s -- android capacitor.config.json', { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString().trim();
    if (!files) return '';
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
    const names = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })
      .filter((n) => n.startsWith('@capacitor/') && n !== '@capacitor/cli').sort();
    const versions = names.map((n) => `${n}@${lock.packages?.[`node_modules/${n}`]?.version || '?'}`).join('\n');
    return createHash('sha256').update(files + '\n' + versions).digest('hex').slice(0, 12);
  } catch { return ''; }
}
