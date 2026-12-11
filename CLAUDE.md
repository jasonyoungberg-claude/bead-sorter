# Bead Sorter: guide for agents

A relaxing mobile game: imported pixel art becomes a board of bead holes, beads start in the wrong holes, and the
player sorts them back by color. HTML/CSS and TypeScript built with Vite (no framework), a WebGL2 renderer, and a
Capacitor 9 Android shell. Game rules are in [README.md](README.md#rules).

Several agents work on this repo in parallel. The layout below exists so that most changes touch one small module;
please keep it that way.

## Commands

```
npm ci                # install (Node 24+ for Capacitor 9; tests and build also run on Node 22)
npm run dev           # dev server at http://localhost:5173
npm run typecheck     # tsc -b: type-check every project (see Types below); run after every change
npm test              # unit tests (Vitest, Node, < 1 s): run after every change to src/core/
npm run test:e2e      # build + Playwright smoke tests in Chromium: run after any UI/play/ change
npm run check         # all three
node scripts/dom-ids.ts  # regenerate src/ui/dom-ids.ts after adding or removing an element id in index.html
npm run build         # static site in dist/
npm run android       # build + copy into android/ (then: cd android && ./gradlew assembleDebug)
```

CI (`.github/workflows/ci.yml`) runs the type check, unit tests, the build and the smoke tests on every PR. Keep it
green.
See "Releases and previews" below for the Pages and APK workflows.

In Claude Code cloud sessions Chromium and Playwright are preinstalled: run `npx playwright test` directly and do
**not** run `npx playwright install`.

## Module map

```
src/
  main.ts              Entry point: calls each module's init*(), then boots. Wiring only, no logic.
  env.d.ts             Globals for the app and tests: window.__bs (DebugHandle), __BUILD_INFO__, vendor APIs.
  style.css            All styles.
  core/                Pure logic. No DOM, no Capacitor, no globals. Unit-tested in Node.
    types.ts           Shared types: Level, GameState, MoveRecord (Route), Selection, Meta; NonEmpty, Triple.
    brand.ts           Newtypes CellIndex, ColorIndex, BoardId and their constructors (cellAt, asCell, asColor, ...).
    result.ts          Result<T, E> (ok, err, attempt) for expected failures, and assertNever for exhaustive switches.
    parse.ts           Parsers for stored data: parseLevel, parseGameState (history checked), parseMeta(s); LoadError.
    settings.ts        The Settings type, DEFAULT_SETTINGS and parseSettings (any stored JSON → valid settings).
    env.d.ts           The few globals core may use (TextEncoder/TextDecoder, atob).
    game.ts            Rules: selection flood fill, flight order (costOrder), moves, tray capacity/unlocks, undo/redo, history.
    level.ts           Seeded RNG, scramble (starting layout, LAYOUTS), LEVEL_SEED (every level's seed), tray size plan
                       (trayPlan) and applyTrayPlan (saved games get the current plan when they load).
    placement.ts       Group-based layouts: hole groups/patches (holeUnits) filled one color each (groupFill);
                       'blobs' carves big groups into compact blobs and spills small groups into neighbours.
    pixel-art.ts       Exact upscale detection (detectScale) and level building (buildLevel).
    animation.ts       Animated GIF / APNG: frame count and exact composited frames (openAnimation), PNG unfiltering.
    import-pipeline.ts Import steps (grid → background → colors), autoSettings defaults, imageToLevel, tapBackground.
    import-bulk.ts     Shared settings for many pictures (sharedDefaults, applyShared) and bulkWarnings.
    grid-fit.ts        Fitted grids for noisy/fractional upscales (fitGrid) and per-cell color sampling.
    background.ts      Background guess from the border and removal (edge flood fill or everywhere, plus areas
                       picked by hand: enclosed background to cut, art to keep).
    palette-reduce.ts  OKLab colors; merge similar / drop rare / max colors clustering; merge look-alikes (memory
                       distance), keep outlines (shared edges, countEdges) and keep saturation options.
    pack.ts            Binary save container (JSON header + typed arrays).
    samples.ts         Built-in starter pictures.
    folders.ts         Folders and their order (Uploads, by name, Built-in, Debug), board order (in progress by %,
                       untouched, completed; or by name, colors, beads, completion), Next board, Play random.
    graphics.ts        Graphics presets, frame-rate choices and frame limiter, render pixel ratio.
    tap-resolve.ts     Tap correction: which hole, bead group, selection or tray a near-miss tap meant (scored by
                       where a player aims, priors per action, drops preferred when unsure); its tuning and parser.
    tap-field.ts       Per-cell tap data over a rectangle (kind, group, depth, deepest neighbour) for tap-resolve and
                       the GPU decision map, so both decide the same way.
    tap-preview.ts     Where the border between each pair of target types lies for a bead size and tuning, measured
                       with tap-resolve on small made-up boards (the Tap correction screen's preview tables).
    test-boards.ts     Debug folder boards (developer menu): edge cases, look-alike colors, up to 2048×2048.
    confirm-tier.ts    Which confirmation a destructive action gets (1 inline, 2 popover, 3 popup) by how many saves.
    save-file.ts       Exported save format: the library, levels, game states and settings in one pack() (encode/decodeSave).
    feel.ts            Game feel tuning: lift/fall/landing curves, flight timing and launch pacing, the landing melody
                       (pentatonic notes by color progress, home note), click loudness, haptic strengths, win timing and jump.
                       Its constants are the defaults: timing and playback code reads the live values from feel().
    tray-tuning.ts     Tray size formula numbers (start = coef × beads^exp rounded, step = a share of the start, floors),
                       TRAY_DEFAULTS, ranges, parseTrayTuning, and trayTuning()/setTrayTuning() for the tuning in use.
    feel-tuning.ts     Live game feel tuning: the tunable numbers (pacing, flights, lift, color complete, win, sound
                       levels, haptics), FEEL_DEFAULTS, ranges, parseFeelTuning, and feel()/setFeel() for the tuning in use.
    symbols.ts         Look-alike colors by memory distance and the symbol each one gets: one plain color per
                       look-alike group, and close colors never share a symbol (DSatur coloring).
    memory-distance.ts Memory distance: how easily two bead colors get mixed up (color vision, glare, CIELAB,
                       size thresholds, color names, shade ramps); closePairs() for whole palettes.
    color-names.ts     Color-name distributions (c3 / XKCD survey data) for the memory distance's name term.
    color-names-data.ts  Generated name table (scripts/color-names-data.ts); don't edit by hand.
    balance.ts         Tray balancing tests: board stats and the X formula, the test values (R2 design points around
                       the centre) and which board plays them (pickTest), the record (moves log, feedback) and the export.
  platform/            Browser/device services. No game rules.
    storage.ts         IndexedDB on web, app-private files on Android (store.getBytes/putBytes/getJSON/putJSON/del,
                       dumpAll/restoreAll for Undo).
    image-files.ts     Expand files/zips into image blobs; decode a blob to RGBA; animated GIF/APNG frames (decodePicture).
    audio.ts           Web Audio effects (sfx.*): dry bead clicks by modal synthesis with variants, the landing
                       melody, completion chords, the mistake knock. No audio files.
    haptics.ts         Haptic effects (haptic.*) as data for the native BeadHaptics bridge; APK only, never navigator.vibrate.
    build-info.ts      Version, build number, commit and channel baked in by vite.config.ts; versionLabel().
    updater.ts         Android self-update: run main's newer web build from Pages, or link the APK if native changed.
    builds.ts          Downloaded web builds (main updates and PR builds) run in place of the APK's own (no new APK).
    build-cache.ts     Downloaded builds on the device: saved.json per folder, PR build cache (reuse, limit), main update record.
    save-files.ts      Exported saves: gzip, base64, and writing the file (browser download, Documents/ on Android).
  render/
    renderer.ts        WebGL2: board as one fragment shader over per-cell textures; tray/flights as sprites.
    bead-styles.ts     GLSL for beads and cells: filled bead shapes, prism holes, per-color symbols.
  ui/                  Menu screen and app-wide UI.
    dom.ts             $(id), toast(), showScreen(), longPressMenu() (long press on a card opens its ⋯ menu).
    dom-ids.ts         Generated (scripts/dom-ids.ts): every element id in index.html and its tag, so $(id) is typed.
    settings.ts        Settings object (localStorage 'bs-settings') and the settings modal.
    graphics.ts        Graphics settings: Low/Medium/High presets, Advanced (frame rate, resolution), refresh rate.
    beads.ts           Bead look settings: shape, symbols on look-alike colors, color vision.
    library.ts         Level list (metas), addLevel, loadLibrary/loadLevel (built-in boards from code), board cards.
    folders.ts         Folder cards, the open folder's bar, folder menus (play random, rename, reset, delete), picker.
    board-sort.ts      The open folder's sort switch (Default, Name, Colors, Beads, Completion; Reverse), in the settings.
    import.ts          importFiles(), addPictures(); the Add images menu (file picker, paste box for pictures and links),
                       Ctrl+V and drag-and-drop entry points.
    import-editor.ts   Import editor screen: simple/advanced settings panel and one picture's preview canvas.
    import-bulk.ts     Bulk import view: picture tiles with shared settings, warnings, tune one, add all.
    update.ts          "Update available" bar on the menu (Android only).
    busy.ts            Full-screen download lock with progress and Cancel (PR builds, updates; back button cancels).
    builds.ts          "Pull request builds" list (developer menu; web: links to previews) and the "Testing PR #n" bar.
    dev-tap.ts         Developer menu: Show tap decisions (scores per tap and the decision borders), Map long
                       presses, Correct mouse clicks (normally touch only) and the Tap correction screen of tuning
                       sliders (session only).
    dev-tap-preview.ts Tap correction screen → Borders preview: tables from core/tap-preview.ts and a bead size slider.
    dev-feel.ts        Developer menu → Game feel: live sliders for core/feel-tuning.ts by section, Reset, Copy values
                       (the changed numbers as JSON); session only, defaults outside developer mode.
    dev-tray.ts        Developer menu → Tray size: sliders for core/tray-tuning.ts with a start/step preview, applied
                       live to new games, loaded saves and the open board; session only, defaults outside developer mode.
    dev.ts             Developer menu (tap the version 5 times; session only; always in PR builds): rule switches,
                       bead layout picker (devLayout), perf overlay, PR builds; the Debug folder shows while it's on.
    balance.ts         Balancing tests (developer menu): New game (a "Balancing Test Boards" picture copied into
                       "Balancing Test Games" with a locked tray, Meta.balance), the feedback popup, Export (JSON).
    saves.ts           Saves menu: export/import (text, file), reset all progress, delete everything, copy from main, delete PR saves.
    confirm.ts         Confirmation tiers: inline Cancel/confirm pair, popover next to the button, full popup;
                       tierFor() picks one (always inline in PR builds).
    undo.ts            Undo button (bottom left, above the tray) after a destructive action; survives a reload.
  play/                Play screen.
    state.ts           Shared state object P, the canvas, the renderer, now(). Document new P fields here.
    session.ts         openLevel, goMenu, saveNow/scheduleSave, win-panel buttons.
    view.ts            Layout of board and tray, view transform (fit, clamp, zoom, center).
    tray.ts            Tray slot model and slot ↔ screen math.
    selection.ts       setSel / selHas (selection highlight).
    lift.ts            Lifted beads: selection rises in waves from the tapped bead, waiting beads, falling back.
    flights.ts         Flight streams: one bead at a time in flight order, alternating destinations, tray in/out.
    moves.ts           Presenting moves: afterMove (starts flights, color-complete effects), undo/redo.
    effects.ts         Color-complete ripple, sparkles at new tray slots, the win (fit, picture presented alone, beads jump in a wave).
    hud.ts             Top bar and tray label.
    input.ts           Tap / long-press / pan / pinch / wheel, keyboard shortcuts, toolbar buttons.
    tap-target.ts      A board tap's meaning (core/tap-resolve.ts) from its screen point; the tap decisions overlay.
    tap-map.ts         Developer overlay: lines where a tap's meaning changes, scored per pixel in a WebGL2 shader from
                       core/tap-field.ts; window.__bs.tap compares it with real taps (e2e).
    loop.ts            requestAnimationFrame loop (kick, setArrival).
    menu.ts            The play screen's ⋯ menu: Reset progress (asks via session.askResetLevel), Reshuffle (developer
                       mode, untouched boards) and Settings.
    balance-log.ts     The open balancing test game's record ('B_<id>'): logs moves, full-tray drops, opens, leaves.
    perf.ts            Performance overlay (developer menu): frame rate, frame times, tap and level-open times.
public/licenses/       Third-party licenses shipped with the app (Lucide icons, c3 color-name data).
tests/
  unit/                Vitest specs for src/core (helpers.ts builds tiny levels and pixel grids; anim-encode.ts writes GIF/APNG).
                       parse.test.ts covers damaged and old saves; dom-ids.test.ts fails when dom-ids.ts is stale.
  e2e/smoke.spec.ts    Playwright: library, settings, a real play session, save/reload, import.
android/               Capacitor Android project (assets/capacitor.*.json and assets/public are generated).
  app/src/main/java/com/beadsorter/app/HapticsPlugin.java  Generic haptics bridge: plays effects the JS describes.
  app/src/debug/res/   Test app overrides: "(test)" name and purple launcher icon (regenerate if the icon changes).
scripts/
  deploy-pages.sh      Publishes a folder into the gh-pages branch (used by the Pages and APK workflows).
  pages-index.ts      Writes the /pr/ index page listing PR previews and the APK, and pr/index.json for the app.
  native-fingerprint.ts  Hash of what the APK contains natively; the build switcher only runs matching builds.
  color-names-data.ts  Builds src/core/color-names-data.ts from c3's c3_data.json (color-name survey counts).
  dom-ids.ts           Writes src/ui/dom-ids.ts from index.html.
tsconfig*.json         Type-check projects (see Types). Scripts run with plain `node` (type stripping, Node 22.18+).
```

### Dependency rules

- `core/` imports only from `core/`. Anything that needs the DOM, storage, sound or time-of-day goes elsewhere.
- `platform/` and `render/` never import from `ui/` or `play/`.
- `ui/` and `play/` may import each other (ES module cycles are fine) but must not run imported code at module
  load time. Register listeners inside an exported `init*()` function and call it from `main.ts`.
- Only `main.ts` and `play/state.ts` have top-level side effects.
- Game rules belong in `core/game.ts`, not in `play/`. `play/` presents results returned by `Game`.

## Conventions

- ES modules, TypeScript with no framework; no new frameworks or build steps without asking. Keep dependencies minimal.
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
  TS template. The `data-lucide` name says which icon it is, so it can be checked or updated later. Don't add the
  `lucide` npm package for this. The license ships in `public/licenses/lucide.txt`. Icons drawn on the canvas (the
  tray padlock in `renderer.ts`) trace the Lucide shape as a distance field; name the icon in a comment there.

## Types

TypeScript is used for type checking only: Vite strips the types, and `npm run typecheck` (`tsc -b`, TypeScript 7)
checks four projects, each with its own rules:

- `tsconfig.kernels.json`: the hot-loop core files (per-cell work on boards up to 2048×2048), listed by name. Indexing
  is unchecked here, so typed-array reads in tight loops need no `!`. A new hot-loop core file goes in its `include`
  and in `tsconfig.core.json`'s `exclude`.
- `tsconfig.core.json`: the rest of `src/core/` (ES2023, no DOM).
- `tsconfig.app.json`: the rest of `src/` (DOM, `vite/client`).
- `tsconfig.node.json`: tests, scripts, configs.

All of them are `strict` with `exactOptionalPropertyTypes`, `noPropertyAccessFromIndexSignature`, `noUnused*`,
`erasableSyntaxOnly` (so no `enum`, `namespace` or parameter properties) and `verbatimModuleSyntax` (types come in
with `import type`; specifiers end in `.ts`). All but the kernels add `noUncheckedIndexedAccess`.

Write the types first, then the code, and make invalid states impossible to build:

- **Start a feature in `core/types.ts`** (or the module that owns the data): the shapes it needs, then the code.
- **Sum types, not flags.** A value that is one of a few shapes is a union with a literal tag (`kind`, `src`, `type`),
  like `Selection`, `Route`, `Gesture` or `LoadError`. Handle it with a `switch` whose `default` calls `assertNever`
  (`core/result.ts`), so a new case is a type error everywhere it isn't handled. For a fixed list of names use
  `const NAMES = [...] as const`, `type Name = (typeof NAMES)[number]` and an `isName` guard; never `enum`.
- **Newtypes** (`core/brand.ts`): `CellIndex`, `ColorIndex` and `BoardId` keep a cell, a color and an id from being
  mixed up. Make them where a value enters (`cellAt`, `asColor`, a parser) and take them in function signatures;
  per-cell loops keep reading plain numbers from typed arrays.
- **Parse at the edges.** Anything from storage, a save file, the network or `localStorage` is `unknown` until a
  parser turns it into a valid value or an error (`core/parse.ts`, `parseSettings`, `parseRemoteBuild`). Never `as`
  stored data into a type.
- **`Result` for expected failures** (a damaged save, a picture that won't decode, a broken build.json). Throw only
  for bugs and for cancellation.
- **Missing values are explicit.** `x?: T` means the field may be absent; write `x?: T | undefined` where callers
  pass `undefined`. Outside the kernels `list[i]` is `T | undefined`: handle it (`??`, an early return, `NonEmpty<T>`)
  and use `!` only where the index is in range by construction, such as a typed-array read in a bounded loop.
- **`readonly`** on data that isn't changed after it's made (`Level`, `Selection`, a move's route).
- `$(id)` is typed from `src/ui/dom-ids.ts`; regenerate it with `node scripts/dom-ids.ts` when index.html ids change.

If the type check reports something impossible after a change to a global declaration (`src/env.d.ts`), the
incremental cache is stale: `rm -rf node_modules/.tsbuild` and run it again.

### Save compatibility

The game is in early development, so changes that break existing saves are allowed when there is a good reason
(a needed feature, a much simpler format). Explain the reason in the PR description under a **Breaking: saves**
heading. Two rules always hold: an old or unreadable save must never crash the app or hide the library (migrate it,
or drop it and start a fresh board), and additive changes should give new fields a default for old saves. Both
happen in `core/parse.ts`: everything read from storage or a save file goes through a parser there, so give a new
field its default in the parser and add a case to `tests/unit/parse.test.ts`. The owner will tighten this before a public release.

Storage keys: `meta` (level list), `L_<id>` (level), `S_<id>` (game state), `B_<id>` (a balancing test game's
record, JSON), `_undo` (a copy of every save for a
minute after Import / Delete everything / Copy from main) and `bs-settings` in localStorage. The
built-in boards (`builtin` in the meta) are never stored as levels: the starter pictures (`starter-<name>` ids, folder
Built-in) are built from `core/samples.ts` at every launch, and the test boards (`debug-<key>`, folder Debug) from
`core/test-boards.ts` while developer mode is on. `meta` keeps only their progress. PR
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
  fingerprint (`scripts/native-fingerprint.ts`: tracked `android/` files, `capacitor.config.json`, `@capacitor/*`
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
- Shared hotspots: `play/state.ts` (P), `core/types.ts`, `index.html`, `style.css`, `main.ts`. Keep edits there additive (append new
  fields, elements or rules near related ones) and don't reorder or reformat existing lines.
- When a feature needs a new concern, add a new module rather than growing an existing one, and add it to the
  module map above in the same PR.
- New rules or import logic come with unit tests in `tests/unit/`. New UI flows should extend
  `tests/e2e/smoke.spec.ts` when they can break silently.
- Refactors must not change behavior: run `npm run check` before and after.
- Boards you build to test, demo or screenshot something (edge cases, look-alike colors, sizes, a layout that once
  broke) belong in `core/test-boards.ts`, so they show up in the Debug folder (developer mode) for the owner and
  later agents. Add one entry with a `key`, a `name` and a comment saying what it tests, even when the board only
  served a screenshot. `tests/unit/test-boards.test.ts` checks every board is valid and playable; add a check when
  the board exists for a specific behavior.
