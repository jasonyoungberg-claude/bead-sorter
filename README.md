# Bead Sorter

A relaxing sorting game: import pixel art, and every pixel becomes a bead hole. Beads start in the wrong holes;
sort them back by color to reveal the picture.

## Rules
- Tap a bead to pick it up together with every touching bead of the same color. Long-press to pick up just one.
- Tap an empty hole of that color: the selected beads fill that hole and the touching empty holes of the same color.
  Long-press a hole to drop just one bead. Leftover beads stay selected.
- Beads in a hole of their own color are fused in place and can't move.
- The tray holds any color, sorts itself by color, and counts as one connected area. Tap the tray to drop beads in it.
- Finishing every hole of a color unlocks more tray slots.
- Undo / redo in the top bar (Ctrl+Z / Ctrl+Y on desktop). The magnifier jumps to an empty hole for the selected color.

## Importing
Add single images, many at once, or `.zip` files of images (PNG, GIF, BMP, WebP, JPEG). Paste from the clipboard
(Ctrl+V or the Paste button) or drag and drop. Upscaled pixel art is detected automatically: an image is only shrunk when
every color edge lines up on a block grid (with a cropped offset allowed), so true 1:1 pixel art is never downscaled.
Transparent pixels become gaps in the board.

## Tech
- Plain HTML/CSS/JS built with Vite. No framework.
- WebGL2: the board is a single fragment shader reading per-cell data from integer textures, so drawing cost depends on
  screen size, not board size (tested with a 2048×2048 board, 4.2M beads). Tray and flying beads are instanced sprites.
- Synthesized Web Audio sound effects. Haptics via `@capacitor/haptics` on Android.
- Saves to IndexedDB on the web (persistent storage requested) and to app-private files via `@capacitor/filesystem` on Android.

## Run
```
npm install
npm run dev        # http://localhost:5173
npm run build      # static site in dist/
npm test           # unit tests (game rules, scrambling, importer, save format)
npm run test:e2e   # build + browser smoke tests with Playwright
```
Requires Node 24+ (Capacitor 9). Before the first `test:e2e` outside CI, run `npx playwright install chromium`.

## Project layout
`src/core` holds the pure, unit-tested logic (rules, level generation, pixel-art import, save format),
`src/platform` the browser and device services, `src/render` the WebGL2 renderer, `src/ui` the menu screen and
`src/play` the play screen. See [CLAUDE.md](CLAUDE.md) for the full module map and contribution conventions.

## Android APK
Needs JDK 21 and the Android SDK (Android Studio installs both).
```
npm run android            # build web + copy into android/
cd android && ./gradlew assembleDebug
# → android/app/build/outputs/apk/debug/app-debug.apk
```
Or open `android/` in Android Studio and press Run. `.github/workflows/android.yml` builds the debug APK on every push to
`main` (and on PRs that touch Android or dependency files) and attaches it to the workflow run. `ci.yml` runs the
tests and build on every PR.
