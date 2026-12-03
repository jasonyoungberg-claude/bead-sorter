# Bead Sorter: guide for agents

A relaxing mobile game: imported pixel art becomes a board of bead holes, beads start in the wrong holes, and the
player sorts them back by color. Plain HTML/CSS/JS built with Vite (no framework, no TypeScript), a WebGL2 renderer,
and a Capacitor 9 Android shell. Game rules are in [README.md](README.md#rules).

Several agents work on this repo in parallel. The layout below exists so that most changes touch one small module;
please keep it that way.

## Commands

```
npm ci                # install (Node 24+ for Capacitor 9; tests and build also run on Node 22)
npm run dev           # dev server at http://localhost:5173
npm test              # unit tests (Vitest, Node, < 1 s): run after every change to src/core/
npm run test:e2e      # build + Playwright smoke tests in Chromium: run after any UI/play/ change
npm run check         # both
npm run build         # static site in dist/
npm run android       # build + copy into android/ (then: cd android && ./gradlew assembleDebug)
```

CI (`.github/workflows/ci.yml`) runs unit tests, the build and the smoke tests on every PR. Keep it green.
`android.yml` builds the debug APK on pushes to `main` and on PRs that touch Android or dependency files.

In Claude Code cloud sessions Chromium and Playwright are preinstalled: run `npx playwright test` directly and do
**not** run `npx playwright install`.

## Module map

```
src/
  main.js              Entry point: calls each module's init*(), then boots. Wiring only, no logic.
  style.css            All styles.
  core/                Pure logic. No DOM, no Capacitor, no globals. Unit-tested in Node.
    game.js            Rules: selection flood fill, moves, tray capacity/unlocks, undo/redo, history encoding.
    level.js           Seeded RNG, scramble (starting layout), tray size plan.
    pixel-art.js       Upscale detection (detectScale), palette/level building, imageToLevel.
    pack.js            Binary save container (JSON header + typed arrays).
    samples.js         Built-in starter pictures.
  platform/            Browser/device services. No game rules.
    storage.js         IndexedDB on web, app-private files on Android (store.getBytes/putBytes/getJSON/putJSON/del).
    image-files.js     Expand files/zips into image blobs; decode a blob to RGBA.
    audio.js           Synthesized Web Audio effects (sfx.*).
    haptics.js         Capacitor haptics / navigator.vibrate (haptic.*).
  render/
    renderer.js        WebGL2: board as one fragment shader over per-cell textures; tray/flights as sprites.
  ui/                  Menu screen and app-wide UI.
    dom.js             $(id), toast(), showScreen().
    settings.js        Settings object (localStorage 'bs-settings') and the settings modal.
    library.js         Level list (metas), addLevel, loadLibrary, menu cards.
    import.js          importFiles() and the file picker, paste and drag-and-drop entry points.
  play/                Play screen.
    state.js           Shared state object P, the canvas, the renderer, now(). Document new P fields here.
    session.js         openLevel, goMenu, saveNow/scheduleSave, win-panel buttons.
    view.js            Layout of board and tray, view transform (fit, clamp, zoom, center).
    tray.js            Tray slot model and slot ↔ screen math.
    selection.js       setSel / selHas (selection highlight).
    moves.js           Presenting moves: flight animation, afterMove, undo/redo.
    effects.js         Color-complete ripple, sparkles, win celebration.
    hud.js             Top bar and tray label.
    input.js           Tap / long-press / pan / pinch / wheel, keyboard shortcuts, toolbar buttons.
    loop.js            requestAnimationFrame loop (kick, setArrival).
tests/
  unit/                Vitest specs for src/core (helpers.js builds tiny levels and pixel grids).
  e2e/smoke.spec.js    Playwright: library, settings, a real play session, save/reload, import.
android/               Capacitor Android project (assets/capacitor.*.json and assets/public are generated).
```

### Dependency rules

- `core/` imports only from `core/`. Anything that needs the DOM, storage, sound or time-of-day goes elsewhere.
- `platform/` and `render/` never import from `ui/` or `play/`.
- `ui/` and `play/` may import each other (ES module cycles are fine) but must not run imported code at module
  load time. Register listeners inside an exported `init*()` function and call it from `main.js`.
- Only `main.js` and `play/state.js` have top-level side effects.
- Game rules belong in `core/game.js`, not in `play/`. `play/` presents results returned by `Game`.

## Conventions

- ES modules, vanilla JS, no new frameworks or build steps without asking. Keep dependencies minimal.
- Match the existing compact style: 2-space indent, single quotes, semicolons, lines up to ~120 columns.
- Start every file with a one-line comment saying what it owns.
- Board cells are indexed `i = y * w + x`. Colors are 1-based palette indices; `0` means empty hole (in `beads`)
  or no hole/gap (in `target`). Palettes are `Uint8Array` RGB triples; pixels from images are `Uint32` ABGR.
- Large boards are real (2048×2048 = 4.2M beads): use typed arrays, avoid per-cell objects and closures in hot loops,
  and keep work proportional to what changed.
- `window.__bs` is a debug handle that the e2e tests depend on. Keep `P`, `store`, `importFiles`, `openLevel`
  and `metas` on it.

### Save compatibility

Players have saves on their devices. Storage keys are `meta` (level list), `L_<id>` (level) and `S_<id>` (game
state), plus `bs-settings` in localStorage. Do not change the `pack` format or existing fields. Add new fields with
a default for old saves (see how `Game` handles a missing `undo`/`moves`).

## Working in parallel

- Branch from `main`, keep each PR to one concern, and prefer touching one module area. Rebase or merge `main`
  before opening the PR.
- Shared hotspots: `play/state.js` (P), `index.html`, `style.css`, `main.js`. Keep edits there additive (append new
  fields, elements or rules near related ones) and don't reorder or reformat existing lines.
- When a feature needs a new concern, add a new module rather than growing an existing one, and add it to the
  module map above in the same PR.
- New rules or import logic come with unit tests in `tests/unit/`. New UI flows should extend
  `tests/e2e/smoke.spec.js` when they can break silently.
- Refactors must not change behavior: run `npm run check` before and after.
