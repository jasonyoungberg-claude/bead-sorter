// Globals of the browser app: the build info Vite bakes in (vite.config.ts) and the e2e tests' debug handle.
import type { BuildInfo } from './platform/build-info.ts';
import type { PlayState } from './play/state.ts';
import type { Meta } from './core/types.ts';
import type { store } from './platform/storage.ts';
import type { importFiles } from './ui/import.ts';
import type { openLevel } from './play/session.ts';
import type { TapProbe } from './play/tap-map.ts';

/** window.__bs: the debug handle main.ts sets up (the e2e tests read it). */
export interface DebugHandle {
  P: PlayState;
  store: typeof store;
  importFiles: typeof importFiles;
  openLevel: typeof openLevel;
  readonly metas: Meta[];
  /** Tap correction: real decisions and the decision borders map's, for comparing the two. */
  tap: TapProbe;
}

declare global {
  interface Window {
    /** Older Safari. */
    webkitAudioContext?: typeof AudioContext;
    __bs: DebugHandle;
  }
  interface Performance {
    /** Chromium only. */
    memory?: { usedJSHeapSize: number };
  }

  /** Replaced by Vite at build time; undefined when the source runs untransformed (unit tests). */
  const __BUILD_INFO__: BuildInfo;
}
