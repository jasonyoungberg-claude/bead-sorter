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
See "Releases and previews" below for the Pages and APK workflows.

In Claude Code cloud sessions Chromium and Playwright are preinstalled: run `npx playwright test` directly and do
**not** run `npx playwright install`.

## Module map

```
src/
  main.js              Entry point: calls each module's init*(), then boots. Wiring only, no logic.
  style.css            All styles.
  core/                Pure logic. No DOM, no Capacitor, no globals. Unit-tested in Node.
    game.js            Rules: selection flood fill, flight order (costOrder), moves, tray capacity/unlocks, undo/redo, history.
    level.js           Seeded RNG, scramble (starting layout, LAYOUTS), tray size plan.
    placement.js       Group-based layouts: hole groups/patches (holeUnits) filled one color each (groupFill).
    pixel-art.js       Exact upscale detection (detectScale) and level building (buildLevel).
    import-pipeline.js Import steps (grid → background → colors), autoSettings defaults, imageToLevel.
    import-bulk.js     Shared settings for many pictures (sharedDefaults, applyShared) and bulkWarnings.
    grid-fit.js        Fitted grids for noisy/fractional upscales (fitGrid) and per-cell color sampling.
    background.js      Background guess from the border and removal (edge flood fill or everywhere).
    palette-reduce.js  OKLab colors; merge similar / drop rare / max colors clustering; merge look-alikes (memory
                       distance), keep outlines (shared edges, countEdges) and keep saturation options.
    pack.js            Binary save container (JSON header + typed arrays).
    samples.js         Built-in starter pictures.
    folders.js         Folders and board order (in progress by %, untouched, completed), Next board, Play random.
    graphics.js        Graphics presets, frame-rate choices and frame limiter, render pixel ratio.
    test-boards.js     Debug folder boards (developer menu): edge cases, look-alike colors, up to 2048×2048.
    import-tests.js    Test imports list (Add images menu, developer mode): bundled test pictures by group, with what each checks.
    confirm-tier.js    Which confirmation a destructive action gets (1 inline, 2 popover, 3 popup) by how many saves.
    save-file.js       Exported save format: the library, levels, game states and settings in one pack() (encode/decodeSave).
    symbols.js         Look-alike colors by memory distance and the symbol each one gets: one plain color per
                       look-alike group, and close colors never share a symbol (DSatur coloring).
    memory-distance.js Memory distance: how easily two bead colors get mixed up (color vision, glare, CIELAB,
                       size thresholds, color names, shade ramps); closePairs() for whole palettes.
    color-names.js     Color-name distributions (c3 / XKCD survey data) for the memory distance's name term.
    color-names-data.js  Generated name table (scripts/color-names-data.mjs); don't edit by hand.
  platform/            Browser/device services. No game rules.
    storage.js         IndexedDB on web, app-private files on Android (store.getBytes/putBytes/getJSON/putJSON/del,
                       dumpAll/restoreAll for Undo).
    image-files.js     Expand files/zips into image blobs; decode a blob to RGBA.
    audio.js           Synthesized Web Audio effects (sfx.*).
    haptics.js         Haptic effects (haptic.*) as data for the native BeadHaptics bridge; APK only, never navigator.vibrate.
    build-info.js      Version, build number, commit and channel baked in by vite.config.js; versionLabel().
    updater.js         Android self-update: run main's newer web build from Pages, or link the APK if native changed.
    builds.js          Downloaded web builds (main updates and PR builds) run in place of the APK's own (no new APK).
    build-cache.js     Downloaded builds on the device: saved.json per folder, PR build cache (reuse, limit), main update record.
    save-files.js      Exported saves: gzip, base64, and writing the file (browser download, Documents/ on Android).
  render/
    renderer.js        WebGL2: board as one fragment shader over per-cell textures; tray/flights as sprites.
    bead-styles.js     GLSL for beads and cells: filled bead shapes, prism holes, per-color symbols.
  ui/                  Menu screen and app-wide UI.
    dom.js             $(id), toast(), showScreen().
    settings.js        Settings object (localStorage 'bs-settings') and the settings modal.
    graphics.js        Graphics settings: Low/Medium/High presets, Advanced (frame rate, resolution), refresh rate.
    beads.js           Bead look settings: shape, symbols on look-alike colors, color vision.
    library.js         Level list (metas), addLevel, loadLibrary/loadLevel (built-in boards from code), board cards.
    folders.js         Folder cards, the open folder's bar, folder menus (play random, rename, reset, delete), picker.
    import.js          importFiles(), addPictures(); the Add images menu (file picker, paste box for pictures and links),
                       Ctrl+V and drag-and-drop entry points.
    import-editor.js   Import editor screen: simple/advanced settings panel and one picture's preview canvas.
    import-bulk.js     Bulk import view: picture tiles with shared settings, warnings, tune one, add all.
    update.js          "Update available" bar on the menu (Android only).
    busy.js            Full-screen download lock with progress and Cancel (PR builds, updates; back button cancels).
    builds.js          "Pull request builds" list (developer menu; web: links to previews) and the "Testing PR #n" bar.
    dev.js             Developer menu (tap the version 5 times; session only; always in PR builds): rule switches,
                       perf overlay, PR builds; the Debug folder shows while it's on.
    import-tests.js    Test pictures (Add images menu, developer mode): previews; import one, or a whole group as one zip.
    saves.js           Saves menu: export/import (text, file), reset all progress, delete everything, copy from main, delete PR saves.
    confirm.js         Confirmation tiers: inline Cancel/confirm pair, popover next to the button, full popup;
                       tierFor() picks one (always inline in PR builds).
    undo.js            Undo button (bottom left, above the tray) after a destructive action; survives a reload.
  play/                Play screen.
    state.js           Shared state object P, the canvas, the renderer, now(). Document new P fields here.
    session.js         openLevel, goMenu, saveNow/scheduleSave, win-panel buttons.
    view.js            Layout of board and tray, view transform (fit, clamp, zoom, center).
    tray.js            Tray slot model and slot ↔ screen math.
    selection.js       setSel / selHas (selection highlight).
    lift.js            Lifted beads: selection rises in waves from the tapped bead, waiting beads, falling back.
    flights.js         Flight streams: one bead at a time in flight order, alternating destinations, tray in/out.
    moves.js           Presenting moves: afterMove (starts flights, color-complete effects), undo/redo.
    effects.js         Color-complete ripple, sparkles, win celebration.
    hud.js             Top bar and tray label.
    input.js           Tap / long-press / pan / pinch / wheel, keyboard shortcuts, toolbar buttons.
    loop.js            requestAnimationFrame loop (kick, setArrival).
    menu.js            The play screen's ⋯ menu: Reset progress (asks via session.askResetLevel) and Settings.
    perf.js            Performance overlay (developer menu): frame rate, frame times, tap and level-open times.
public/licenses/       Third-party licenses shipped with the app (Lucide icons, c3 color-name data).
public/import-tests/   Test pictures for Test imports, one folder per group (listed in core/import-tests.js).
tests/
  unit/                Vitest specs for src/core (helpers.js builds tiny levels and pixel grids).
  e2e/smoke.spec.js    Playwright: library, settings, a real play session, save/reload, import.
android/               Capacitor Android project (assets/capacitor.*.json and assets/public are generated).
  app/src/main/java/com/beadsorter/app/HapticsPlugin.java  Generic haptics bridge: plays effects the JS describes.
  app/src/debug/res/   Test app overrides: "(test)" name and purple launcher icon (regenerate if the icon changes).
scripts/
  deploy-pages.sh      Publishes a folder into the gh-pages branch (used by the Pages and APK workflows).
  pages-index.mjs      Writes the /pr/ index page listing PR previews and the APK, and pr/index.json for the app.
  native-fingerprint.mjs  Hash of what the APK contains natively; the build switcher only runs matching builds.
  color-names-data.mjs  Builds src/core/color-names-data.js from c3's c3_data.json (color-name survey counts).
  import-tests/        Makes public/import-tests/ (Pillow for GIF/APNG/JPEG, Node for the look-alike PNGs).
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
- Icons come from [Lucide](https://lucide.dev/icons/) and nowhere else: don't hand-draw icons or mix in another set.
  Find the icon on lucide.dev, copy its inner elements (no `width`/`height`/`stroke` attributes; `style.css` already
  sets Lucide's 2px round stroke) into `<svg viewBox="0 0 24 24" data-lucide="<name>">`, inline in the HTML or the
  JS template. The `data-lucide` name says which icon it is, so it can be checked or updated later. Don't add the
  `lucide` npm package for this. The license ships in `public/licenses/lucide.txt`. Icons drawn on the canvas (the
  tray padlock in `renderer.js`) trace the Lucide shape as a distance field; name the icon in a comment there.

### Save compatibility

The game is in early development, so changes that break existing saves are allowed when there is a good reason
(a needed feature, a much simpler format). Explain the reason in the PR description under a **Breaking: saves**
heading. Two rules always hold: an old or unreadable save must never crash the app or hide the library (migrate it,
or drop it and start a fresh board), and additive changes should give new fields a default for old saves (see how
`Game` handles a missing `undo`/`moves`). The owner will tighten this before a public release.

Storage keys: `meta` (level list), `L_<id>` (level), `S_<id>` (game state), `_undo` (a copy of every save for a
minute after Import / Delete everything / Copy from main) and `bs-settings` in localStorage. The
built-in boards (`builtin` in the meta) are never stored as levels: the starter pictures (`starter-<name>` ids, folder
Built-in) are built from `core/samples.js` at every launch, and the test boards (`debug-<key>`, folder Debug) from
`core/test-boards.js` while developer mode is on. `meta` keeps only their progress. PR
previews (and PR builds run inside the Android app) add a `-pr-<n>` suffix to the database, the Android save folder
and the settings name so they never touch the real saves. PR saves start empty; `store.copyFromMain()` (Saves →
Copy from main) copies the real saves in one way (on Android a `_copy-pending` marker makes an interrupted copy rerun
at the next `store.init()`). Developer mode lives in sessionStorage (`bs-dev`), never in the settings.

## Releases and previews

- **Version:** `version` in `package.json` is the player-facing version (shown in Settings and used as the Android
  versionName). The build number is the commit count and increases on its own; the Android versionCode uses it.
- **GitHub Pages** (`pages.yml`): `main` is published at https://jasonyoungberg-claude.github.io/bead-sorter/ and
  each open PR from this repo at `/pr/<n>/` (index at `/pr/`), removed when the PR closes.
- **PR builds in the app:** Developer menu → Pull request builds lists open PRs from `pr/index.json`. A PR whose native
  fingerprint (`scripts/native-fingerprint.mjs`: tracked `android/` files, `capacitor.config.json`, `@capacitor/*`
  versions) matches the installed APK can be downloaded and run in place, using Capacitor's `WebView.setServerBasePath`.
  PR builds are never persisted, so the app always starts on main and a broken PR build is undone by restarting it;
  a main update persists once it calls `confirmBuild()` at boot. Downloaded PR builds are cached under
  `pr-cache/builds/` (the newest download of each PR, the 10 most recently used) and reused until the PR's build
  changes, also offline; main updates live in `builds/` and record that they booted in their own `saved.json` as well
  as in localStorage. Keep `initBuilds()` in the boot sequence and `build.json` in `dist/`.
- **APK** (`android.yml`): built only on pushes to `main` and on PRs touching the paths in its `paths:` filter.
  Keep that filter narrow; APK builds are slow and the owner wants to avoid needless rebuilds. On `main` the APK is
  signed with the release key (secrets in the `release` environment, readable only from `main`) and published to `/apk/` with `version.json`. Installed apps
  update themselves by downloading main's web build (same mechanism as PR builds, no install permission); only a
  native change sends the player to the new APK. PR builds are debug APKs with the app ID `com.beadsorter.app.test`,
  so they install next to the real game, with a purple icon from `android/app/src/debug/res/`. They are published
  to `/pr/<n>/apk/` and linked in a comment on the PR. Never change `applicationId`, the signing setup or the update URL without
  the owner's go-ahead, and say in the PR when a change needs testing on a real device.

## Repository and accounts

`jasonyoungberg-claude` is the GitHub account agents work through; the project owner reviews and merges from a
separate account. Don't merge a PR unless the owner asks.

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
- Boards you build to test, demo or screenshot something (edge cases, look-alike colors, sizes, a layout that once
  broke) belong in `core/test-boards.js`, so they show up in the Debug folder (developer mode) for the owner and
  later agents. Add one entry with a `key`, a `name` and a comment saying what it tests, even when the board only
  served a screenshot. `tests/unit/test-boards.test.js` checks every board is valid and playable; add a check when
  the board exists for a specific behavior.
- Picture files you import to test something (animations, noisy upscales, look-alike colors) belong in
  `public/import-tests/<group>/`, listed in `core/import-tests.js` with a note on what to look for, and made by a script
  in `scripts/import-tests/`. Keep them small: every file ships in each web build the app downloads.
