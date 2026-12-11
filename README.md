# Bead Sorter

A relaxing sorting game: import pixel art, and every pixel becomes a bead hole. Beads start in the wrong holes;
sort them back by color to reveal the picture.

**▶ [Play in your browser](https://jasonyoungberg-claude.github.io/bead-sorter/)** ·
**📱 [Install on Android](https://jasonyoungberg-claude.github.io/bead-sorter/apk/bead-sorter.apk)** ·
[Test builds of open pull requests](https://jasonyoungberg-claude.github.io/bead-sorter/pr/)

On Android, open the downloaded APK and allow installs from your browser when asked. The installed app checks for
new versions on its own and offers an **Update** button.

Every open pull request has a browser preview at `/pr/<number>/`. A preview keeps its own saves and starts with
none (Settings → Saves → **Copy from main** copies the real ones in). The installed Android app
can run most of them too ([Testing pull requests in the app](#testing-pull-requests-in-the-app)). Pull requests that
change the Android app instead get a test APK, linked in a comment on the PR, that installs next to the real game as
"Bead Sorter (test)" with a purple icon.

## Rules
- Tap a bead to pick it up together with every touching bead of the same color (beads that touch at a corner count).
  Long-press to pick up just one. While holding beads, long-press another bead of their color to add it, or one of
  the lifted beads to put just that one down.
- Tap an empty hole of that color: the selected beads fill that hole and the touching empty holes of the same color.
  Long-press a hole to drop just one bead. Leftover beads stay selected.
- A tap that just misses still counts: it goes to the nearest hole the selection fits, bead group or tray, judged by
  where you'd aim for each (a lone bead's center, a little inside a big group) and how likely each action is. While
  you hold beads, a matching hole or the tray right next to the tap is preferred, and the beads just above the tray
  (within about 1.5 mm of its edge) count as the tray. Mouse clicks are precise, so they act on exactly what's under
  the cursor.
- Beads in a hole of their own color are fused in place and can't move.
- The tray holds any color, sorts itself by color, and counts as one connected area. Tap the tray to drop beads in it.
- Finishing every hole of a color unlocks more tray slots, the same number for every color of a picture: a quarter
  of the tray's starting size, which grows with the picture (8 slots for small ones, 36 for 2,500 beads).
- Undo / redo in the top bar (Ctrl+Z / Ctrl+Y on desktop). The magnifier jumps to an empty hole for the selected color.
- The ⋯ menu in the top bar has **Reset progress** once you've made a move (it asks first and offers Undo) and
  **Settings**, so you don't have to go back to the levels.
- Every picture starts from the same fixed seed, so a picture always starts the same way: opening it again or
  resetting it brings back the same starting layout. In developer mode the ⋯ menu also has **Reshuffle** before the
  first move (a new random seed, with no question and no Undo); an untouched picture goes back to the fixed seed when
  you open it again.
- Starting layout (developer menu → Bead layout, for new games, resets and Reshuffle; players always get the
  default). The default, **Color blobs**: each
  connected group of same-color holes starts filled mostly with one other color; a group that needs several colors
  gets them as compact blobs, and small groups merge with their neighbours into blobs of one color. The others:
  Color groups (one color per group, filled outward from a point), Patches, Swapped colors, Clumpy and Scattered.
  No bead starts in a hole of its own color unless one color covers more than half the picture.

## Folders
- Pictures live in folders. Adding several pictures at once makes a new folder (named after the zip, or the date);
  adding one picture puts it in Uploads. Either way you can pick another folder before adding.
- In a folder, pictures you've started come first (highest % first), then untouched ones, then finished ones; ties
  are alphabetical. A picture's menu can move it to another folder.
- Every folder has a ⋯ menu (on its card, and next to Play random inside it): Play random, Rename, Reset progress
  and Delete (see [Confirmations and Undo](#confirmations-and-undo)).
- Built-in (the starter pictures) and Debug (the developer test boards) are protected: they can't be renamed or
  deleted, nothing else goes in them, and their pictures can only have their progress reset (not be renamed, moved
  or deleted).
  They are built into the game, so a broken save can't change or remove them; a saved game that doesn't fit its
  picture is replaced by a fresh start.
- Play random opens an unfinished picture from the folder (any picture once all are done). After a win, Next board
  opens the first unfinished picture in the folder's order.

## Importing
Add single images, many at once, or `.zip` files of images (PNG, GIF, BMP, WebP, JPEG). Paste from the clipboard
(Ctrl+V, or *Add images* → long-press the paste box → Paste), paste or type a link to a picture, or drag and
drop. Transparent pixels become gaps in the board. Links load only from sites that allow it (CORS).

Pictures open in the **import editor**, which starts from the automatic settings and shows the **Original** picture
or the **Pixel art** it becomes (one crisp pixel per bead, cells always square). Fit frames the part that becomes
the board. Transparent margins are always cropped. The simple view has **Pixel grid** (Auto or
Off), **Remove background** (tap the picture to pick its color, or an area to remove or keep just that area),
**Merge similar**, **Max colors** and the resulting palette. **Advanced settings** (remembered) open three tabs, plus a fourth for animated pictures. Frame and Grid
switch the preview to the original, Background and Colors to the pixel art. Only the original on the Grid tab shows
the picture unstretched (non-square cells stay non-square) with grid lines over it; background removal shows only
in the pixel art.
- **Frame** (animated GIF and APNG only). A scrollable list of every frame; tap one to build the board from it.
  Grid and background settings left on Auto follow each frame. Imports without the editor use the first frame.
- **Grid.** Clean upscales are found exactly (every color edge on a block grid; true 1:1 pixel art is never shrunk).
  Blurry or JPEG-compressed pictures get a fitted grid, fractional cell sizes included. Adjust the cell size,
  offset or columns × rows by hand, or go back to Auto or Every pixel.
- **Background.** The border color is pre-picked; tap the picture to pick more. *Outside* removes it where it
  touches the edge, *Everywhere* removes it inside too. Taps also work on one area at a time: background color shut
  inside the picture (which Outside can't reach) is striped in the pixel art, and tapping an area removes just that
  area, even when the art uses the same color elsewhere. Tapping a removed area keeps it (white eyes on a white
  background with Everywhere). Every tap flips what was tapped, so tapping it again brings it back. The **Undo**
  button on the picture steps back through taps, color removals and *Reset areas* (which drops every area picked by
  hand); the colors' × buttons remove a color. The same taps work in the simple view once Remove background is on.
- **Colors.** *Merge similar* joins colors closer than the given perceptual distance (OKLab, where black to white is
  100; about 2 is barely visible), *Drop rare colors* folds specks into their closest color, and *Max colors* caps
  the palette. Merged colors use their average (or, if you choose, the most used one).

Several pictures (or a zip) open side by side with **shared settings**: each picture still gets its own detected
grid and background color, and the panel's choices apply to all of them. Pictures that don't look like the rest
(a different kind of picture, no plain background, a different background color) are flagged; tap any picture to
tune it on its own, and untick the ones to leave out.

### How it works
- **Grid fitting** (`core/grid-fit.js`): sum color changes between neighbouring columns (and rows) into an edge
  profile, ignoring changes under the picture's noise level. Each peak becomes an edge at a sub-pixel position. Every
  cell size from 2 to 160 px is tried by folding the edges modulo that size and measuring how much edge energy lands
  on one line position; the score favors the true size over its halves and doubles. A weighted least-squares fit
  of edges to lines then pins down the size and offset. Each cell's color is the majority (or per-channel median)
  of its middle 60%, which skips blurred edges and JPEG ringing.
- **Background** (`core/background.js`): the most common border color (or a two-gray transparency checker), removed
  with a 4-way flood fill from the edges so it can't leak through diagonal outlines.
- **Colors** (`core/palette-reduce.js`): agglomerative clustering in OKLab, a perceptual color space. Merge joins
  the closest pair until it is farther apart than the threshold; max colors joins the pair with the lowest Ward
  cost, so rare colors fold into close common ones first while large distinct areas keep theirs.

## Saves
Settings → **Saves** manages everything the game keeps: pictures, progress and settings.
- **Export**: *Copy as text* puts the whole save on the clipboard as base64 text (and in the box below);
  *Download file* saves the same data as a binary `.beadsave` file (Documents/Bead Sorter/ in the Android app).
  Both are gzipped.
- **Import**: paste the text into the box and tap *Import text*, or *Upload file*. Either replaces all saves.
- **Reset all progress** starts every picture over and keeps the pictures; **Delete everything** deletes all pictures
  you added, all progress and settings and starts over with the built-in pictures.
- In a PR build: **Copy from main** replaces the PR's saves with a copy of the real ones.
- In developer mode: **Delete all PR saves** removes the saves of every PR build.

## Confirmations and Undo
Anything that resets progress or deletes asks first, in one of three ways depending on how much it touches:
1. **Inline**: the button turns into a Cancel / confirm pair (in a ⋯ menu, two rows). Used for PR save data, so
   testing never nags: **everything in a PR build** asks this way, as do Copy from main, Delete all PR saves and the
   Debug boards' Reset progress.
2. **Popover**: a small box next to the button, for anything that changes one picture's save: a picture's Reset
   progress or Delete, Reset progress in the play screen's ⋯ menu, Play again on the win panel, a folder with one
   picture.
3. **Popup**: a full confirmation dialog, for anything that changes several saves: a folder's Reset progress or
   Delete, and on the real game's Saves screen Import, Reset all progress and Delete everything.

The wording is always **Reset progress** (the picture stays and starts over) or **Delete** (it's gone). Reset progress
only shows where there is progress: not on untouched pictures, folders with nothing started, or Saves when nothing
has been played. Afterwards an
**Undo** button shows in the bottom left for 8 seconds (above the tray on the play screen). Undo puts back the
pictures, progress and settings as they were. Actions that reload the app (Import, Delete everything, Copy from main)
keep a copy of every save for a minute, so Undo still shows after the reload. Delete all PR saves has no Undo.

## Developer menu
In Settings, tap the version line 5 times to show a **Developer** row. Developer mode lasts until the app (or the
browser tab) closes, and PR builds are always in it. While it's on, the library shows a protected **Debug** folder
with boards that test the game rather than look nice: 2 beads, a checkerboard, close shades, 256 colors, islands and
gaps, rings, wide and tall strips, 512×512 and 2048×2048 (their progress is kept when developer mode ends). The menu
has three switches, kept for the session:
- **Infinite tray**: the tray takes any number of beads. It grows (with smaller slots) up to its usual height; beads
  past that aren't drawn but still count.
- **Performance overlay**: frame rate, average and worst frame time (JavaScript only), the longest gap between frames,
  canvas and board size, and how long the last tap and the last level load took.
- **Wrong-color moves**: beads can go into any empty hole; a drop fills the tapped hole and the touching empty holes
  of that hole's color. Beads in the wrong hole can be picked up again.

**Balancing test → New game** plays a tray size test: it takes a picture from a folder named **Balancing Test
Boards** (add pictures to it like any folder), copies it into **Balancing Test Games** and gives it a tray start and
step picked for the test, locked for that game (the developer rules and Tray size tuning don't apply to it). The
values spread around `X = largest color + 3√beads`, start `X/12` and step `3X/(4 × colors)`, from ×0.42 to ×2.38 each:
the first test is the centre and later ones spread evenly over the square (an R2 sequence), on the picture played least
so far. The game logs every move, undo, redo, full-tray drop and when it was opened and left. Finishing asks for
feedback (a score from 1 to 10, whether the tray felt too small, about right or too big, and notes); the ⋯ menu has
**Feedback…** any time. **Balancing data → Export** saves every test game as one JSON file (the board, the values, the
seed, the log, the result and the feedback).

It also has **Pull request builds**: on the web it lists the open pull requests and opens a PR's preview page (or the
main site); in the app it runs them in place ([Testing pull requests in the app](#testing-pull-requests-in-the-app)).

**Hide menu** turns every switch off and hides the row again (not in PR builds).

## Tech
- Plain HTML/CSS/JS built with Vite. No framework.
- WebGL2: the board is a single fragment shader reading per-cell data from integer textures, so drawing cost depends on
  screen size, not board size (tested with a 2048×2048 board, 4.2M beads). Tray and flying beads are instanced sprites.
- Icons from [Lucide](https://lucide.dev) (ISC license, in `public/licenses/lucide.txt`), inlined as SVG.
- Synthesized Web Audio sound effects. Haptics only in the Android app: `src/platform/haptics.js` describes effects as data
  (`VibrationEffect` primitives, envelopes, waveforms) and a generic native bridge (`android/.../HapticsPlugin.java`)
  plays them, so effects change with web updates. The web build never vibrates.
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
Or open `android/` in Android Studio and press Run. Debug builds are the test app ("Bead Sorter (test)", purple icon,
app ID `com.beadsorter.app.test`). `.github/workflows/android.yml` builds the APK on every push to `main` and on PRs
that touch Android or dependency files; `ci.yml` runs the tests and build on every PR.

## Android releases
Every push to `main` builds a release APK signed with the project's permanent key and publishes it to
https://jasonyoungberg-claude.github.io/bead-sorter/apk/bead-sorter.apk, and the web build to the site root.
The installed app checks the site's `build.json` when it starts or resumes and shows an **Update** button when a newer
build is out. Tapping it downloads the new web files into the app and restarts it, with no install and no extra
permission. Only a version that changes the native app (files in `android/`, `capacitor.config.json` or the
Capacitor packages) needs a new APK; then the button says **Download** and opens the APK in the browser to install.

### Testing pull requests in the app
Developer menu → **Pull request builds** lists the open pull requests. Tap one to download its web build and run it
inside the installed app; tap **Main version** to go back. A bar on the menu shows which PR is running. The app always
starts on the main version, so closing and reopening it also leaves a PR build (a broken one included). A PR build
keeps its own saves, starting with none, so nothing you do in it touches the real ones; Settings → Saves →
**Copy from main** copies the real saves in. Only PRs that don't change anything native (files in `android/`,
`capacitor.config.json` or the Capacitor packages) can be run this way; the others are marked "Needs a new APK" and
need their test APK instead. Downloaded PR builds stay on the phone (the 10 used most recently) and are marked
**Saved**: opening one again skips the download until the PR gets a new build, and without a connection the list shows
the saved builds so they still open. Builds of closed PRs are deleted the next time the list loads. While a PR build or an
update downloads, the screen shows its progress and a **Cancel** button (Android's back button cancels too); without
a connection the download gives up after a few seconds instead of waiting. A downloaded main
update stays the app's version across restarts and PR builds until a newer update or APK replaces it.
If an update won't start, close and reopen the app to get the previous build back.
Installing a new APK always returns to the build inside it.

Signing needs three secrets in a GitHub environment named `release` (Settings → Environments), limited to the `main`
branch: `ANDROID_KEYSTORE_BASE64` (the keystore file, base64-encoded), `ANDROID_KEYSTORE_PASSWORD` and
`ANDROID_KEY_ALIAS`. Only `main` builds can read them. PRs that touch Android files build a debug APK, published at
`/pr/<number>/apk/bead-sorter-test.apk` and linked in a comment on the PR, that installs as a separate
"Bead Sorter (test)" app with its own saves and no self-update; each one is signed with a throwaway key, so uninstall
the previous test app before installing a newer one. Losing the key means the app can't be updated anymore, so keep a backup.

Creating the key (needs `keytool`, which comes with any JDK, including the one inside Android Studio):
```
keytool -genkeypair -v -storetype PKCS12 -keystore bead-sorter-release.keystore -alias bead-sorter \
  -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=Bead Sorter"
base64 -w0 bead-sorter-release.keystore > keystore.b64     # macOS: base64 -i bead-sorter-release.keystore -o keystore.b64
```

The version shown in Settings is `version` from `package.json` plus a build number (the commit count, which is also
the Android versionCode).

