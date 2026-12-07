// Globals of the browser app: the build info Vite bakes in (vite.config.ts) and the e2e tests' debug handle.
import type { BuildInfo } from './platform/build-info.ts';

declare global {
  interface Window {
    /** Older Safari. */
    webkitAudioContext?: typeof AudioContext;
  }

  /** Replaced by Vite at build time; undefined when the source runs untransformed (unit tests). */
  const __BUILD_INFO__: BuildInfo;
}
