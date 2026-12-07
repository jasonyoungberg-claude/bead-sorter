// Full-screen lock while a build downloads (a PR build, an update): what is happening, a progress bar, and Cancel.
import { $ } from './dom.ts';

let ctl: AbortController | null = null;

/** progress(text, done, total): what withBusy's task reports. */
export type Progress = (text: string, done?: number, total?: number) => void;

export const isBusy = () => !!ctl;

/** Cancel the running download (the Cancel button, or Android's back button). */
export function cancelBusy() {
  if (!ctl || ctl.signal.aborted) return;
  ctl.abort();
  $('busyText').textContent = 'Cancelling…';
  $('busyCancel').disabled = true;
}

/**
 * Lock the screen while `fn(signal, progress)` runs; progress(text, done, total) updates the panel. Cancel aborts
 * `signal`. Resolves with fn's result, rejects with its error; the lock is lifted either way, except when `keep`
 * returns true for the result (the app is about to reload into another build, so it stays locked until then).
 */
export async function withBusy<T>(title: string, fn: (signal: AbortSignal, progress: Progress) => Promise<T>,
  keep: (result: T) => boolean = () => false) {
  if (ctl) throw new Error('Already downloading');
  ctl = new AbortController();
  $('busyTitle').textContent = title;
  $('busyText').textContent = 'Connecting…';
  $('busyFill').style.width = '0%';
  $('busyCancel').disabled = false;
  $('busy').classList.add('show');
  const progress = (text: string, done = 0, total = 0) => {
    if (ctl!.signal.aborted) return;
    $('busyText').textContent = text;
    $('busyFill').style.width = total ? `${Math.round(100 * done / total)}%` : '0%';
  };
  let result, hold = false;
  try {
    result = await fn(ctl!.signal, progress);
    hold = keep(result);
    return result;
  } finally {
    if (hold) { $('busyText').textContent = 'Starting…'; $('busyCancel').disabled = true; }
    else { $('busy').classList.remove('show'); ctl = null; }
  }
}

export function initBusy() {
  $('busyCancel').addEventListener('click', cancelBusy);
}
