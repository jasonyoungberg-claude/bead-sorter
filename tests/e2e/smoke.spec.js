// End-to-end smoke test: boots the built app in Chromium and plays a few moves through the real UI.
// It reads game state through the `window.__bs` debug handle that main.js exposes.
import { test, expect } from '@playwright/test';

const SAMPLES = ['Little heart', 'Cactus', 'Sunset', 'Ringed planet'];

/** Screen position of board cell i, from the live view transform. */
function cellPoint(page, i) {
  return page.evaluate((i) => {
    const { P } = window.__bs;
    const w = P.game.w, v = P.view;
    return { x: v.tx + ((i % w) + 0.5) * v.scale, y: v.ty + (Math.floor(i / w) + 0.5) * v.scale };
  }, i);
}

test.beforeEach(async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.errors = errors;
  await page.goto('/');
  await page.waitForFunction(() => window.__bs && document.querySelectorAll('#levels .card').length > 0);
});

test.afterEach(async ({ page }) => {
  expect(page.errors).toEqual([]);
});

test('library shows the starter pictures', async ({ page }) => {
  await expect(page.locator('#levels .card')).toHaveCount(SAMPLES.length);
  await expect(page.locator('#levels .card .name')).toHaveText(SAMPLES);
  await expect(page.locator('#updateBar')).toBeHidden(); // self-update is Android-only
  await expect(page.locator('#buildBar')).toBeHidden(); // so is the PR build switcher
});

test('settings modal opens, toggles and closes', async ({ page }) => {
  await page.click('#settingsBtn');
  await expect(page.locator('#settings')).toHaveClass(/show/);
  await expect(page.locator('#versionInfo')).toHaveText(/^Version \d+\.\d+\.\d+ · build \d+ · \w+$/);
  await expect(page.locator('#devRow')).toBeHidden(); // developer menu: tap the version 5 times
  await expect(page.locator('#savesRow')).toBeVisible();
  await page.locator('#optSound').uncheck();
  await page.selectOption('#optShape', 'square');
  await page.selectOption('#optSymbols', 'similar');
  await page.click('#settingsClose');
  await expect(page.locator('#settings')).not.toHaveClass(/show/);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('bs-settings')));
  expect(saved.sound).toBe(false);
  expect(saved.beadShape).toBe('square');
  expect(saved.symbols).toBe('similar');
});

test.describe('graphics settings', () => {
  test.use({ deviceScaleFactor: 2 });
  const canvasRatio = (page) => page.evaluate(() => { const c = document.getElementById('gl'); return c.width / c.clientWidth; });

  test('presets and advanced controls set frame rate and resolution', async ({ page }) => {
    await page.click('#settingsBtn');
    await expect(page.locator('#gfxPreset button.on')).toHaveText('Medium'); // default
    await expect(page.locator('#gfxSummary')).toHaveText('60 fps · 100%'); // Medium targets 2x, this screen's native
    await expect(page.locator('#gfxAdv')).toBeHidden();
    await page.click('#gfxPreset button[data-preset="low"]');
    await expect(page.locator('#gfxPreset button.on')).toHaveText('Low');
    await expect(page.locator('#gfxSummary')).toHaveText('30 fps · 50%');
    let saved = await page.evaluate(() => JSON.parse(localStorage.getItem('bs-settings')));
    expect(saved.gfx).toBe('low');

    await page.click('#gfxAdvBtn');
    await expect(page.locator('#gfxAdv')).toBeVisible();
    await expect(page.locator('#resInfo')).toHaveText(/^50% · \d+×\d+ pixels$/);
    await page.locator('#optRes').fill('2'); // slider stops: 25, 30, 33.3, ... (core/graphics.js RES_STEPS)
    await expect(page.locator('#resInfo')).toHaveText(/^33% · /);
    await page.locator('#optRes').fill('11'); // 80%
    await expect(page.locator('#gfxPreset button.on')).toHaveCount(0);
    await expect(page.locator('#gfxSummary')).toHaveText('Custom · 30 fps · 80%');
    saved = await page.evaluate(() => JSON.parse(localStorage.getItem('bs-settings')));
    expect([saved.gfx, saved.fps, saved.res]).toEqual(['custom', 30, 0.8]);

    // The board canvas renders at the chosen fraction of the screen's pixel density.
    await page.click('#settingsClose');
    await page.locator('#levels .card', { hasText: 'Cactus' }).click();
    await expect(page.locator('#play')).toHaveClass(/active/);
    await expect.poll(() => canvasRatio(page)).toBeCloseTo(1.6, 1);
    await page.click('#backBtn');
    await page.click('#settingsBtn');
    await expect(page.locator('#gfxAdv')).toBeVisible(); // custom values open the advanced panel
    await page.click('#gfxPreset button[data-preset="high"]');
    await page.click('#settingsClose');
    await page.locator('#levels .card', { hasText: 'Cactus' }).click();
    await expect.poll(() => canvasRatio(page)).toBeCloseTo(2, 1);
  });
});

test('play: select, move to tray, place in a hole, undo, back to menu', async ({ page }) => {
  await page.locator('#levels .card', { hasText: 'Little heart' }).click();
  await expect(page.locator('#play')).toHaveClass(/active/);
  await expect(page.locator('#levelName')).toHaveText('Little heart');
  await expect(page.locator('#progressText')).toHaveText(/%$/);

  // Tap a movable bead: it and its same-color neighbours get selected.
  const first = await page.evaluate(() => {
    const g = window.__bs.P.game;
    for (let i = 0; i < g.beads.length; i++) if (g.beads[i] && !g.isLocked(i)) return i;
    return -1;
  });
  expect(first).toBeGreaterThanOrEqual(0);
  let p = await cellPoint(page, first);

  // Long-press picks up exactly one bead; tapping empty space clears it.
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.waitForTimeout(600);
  await page.mouse.up();
  expect(await page.evaluate(() => window.__bs.P.game.selCount(window.__bs.P.sel))).toBe(1);
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.__bs.P.sel)).toBeNull();

  await page.mouse.click(p.x, p.y);
  const selected = await page.evaluate(() => window.__bs.P.game.selCount(window.__bs.P.sel));
  expect(selected).toBeGreaterThan(0);
  await expect(page.locator('#selBadge')).toHaveText(/selected/);

  // Tap the tray: the beads leave the board.
  const trayY = await page.evaluate(() => window.__bs.P.tray.y + window.__bs.P.tray.h / 2);
  await page.mouse.click(200, trayY);
  const trayCount = await page.evaluate(() => window.__bs.P.game.trayCount);
  expect(trayCount).toBeGreaterThan(0);

  // Fill one of the holes that just opened with a matching bead from the board.
  const move = await page.evaluate(() => {
    const g = window.__bs.P.game;
    for (let hole = 0; hole < g.beads.length; hole++) {
      if (g.beads[hole] !== 0 || !g.target[hole]) continue;
      for (let b = 0; b < g.beads.length; b++) {
        if (g.beads[b] === g.target[hole] && !g.isLocked(b)) return { hole, bead: b, before: g.correctTotal };
      }
    }
    return null;
  });
  if (move) {
    p = await cellPoint(page, move.bead);
    await page.mouse.click(p.x, p.y);
    p = await cellPoint(page, move.hole);
    await page.mouse.click(p.x, p.y);
    const after = await page.evaluate(() => window.__bs.P.game.correctTotal);
    expect(after).toBeGreaterThan(move.before);
  }

  // Undo everything back to the start.
  const moves = await page.evaluate(() => window.__bs.P.game.undoStack.length);
  for (let k = 0; k < moves; k++) await page.click('#undoBtn');
  await expect(page.locator('#undoBtn')).toBeDisabled();
  expect(await page.evaluate(() => window.__bs.P.game.trayCount)).toBe(0);
  await page.click('#redoBtn');
  expect(await page.evaluate(() => window.__bs.P.game.trayCount)).toBeGreaterThan(0);

  // Back to the menu saves progress; it survives a reload.
  await page.click('#backBtn');
  await expect(page.locator('#menu')).toHaveClass(/active/);
  await page.reload();
  await expect(page.locator('#levels .card')).toHaveCount(SAMPLES.length);
  await page.locator('#levels .card', { hasText: 'Little heart' }).click();
  await expect(page.locator('#play')).toHaveClass(/active/);
  expect(await page.evaluate(() => window.__bs.P.game.trayCount)).toBeGreaterThan(0);
});

test('developer menu: unlock, test boards, infinite tray, wrong-color moves, perf overlay', async ({ page }) => {
  await page.click('#settingsBtn');
  await expect(page.locator('#devRow')).toBeHidden();
  for (let k = 0; k < 5; k++) await page.click('#versionInfo');
  await expect(page.locator('#devRow')).toBeVisible();
  await page.click('#devBtn');
  await expect(page.locator('#dev')).toHaveClass(/show/);
  await expect(page.locator('#buildsRow')).toBeVisible(); // on the web, the PR list links to the preview pages
  for (const id of ['#devBoards', '#devTray', '#devAnyHole', '#devPerf']) await page.locator(id).check();
  await page.click('#devClose');
  await page.click('#settingsClose');

  // Test boards get their own section after the pictures.
  await expect(page.locator('.levels-head')).toHaveText('Test boards');
  await expect(page.locator('#levels .card')).toHaveCount(SAMPLES.length + 10, { timeout: 20000 });
  await page.locator('#levels .card', { hasText: 'Checkerboard' }).click();
  await expect(page.locator('#play')).toHaveClass(/active/);
  await expect(page.locator('#perf')).toBeVisible();
  await expect(page.locator('#perf')).toContainText('board 12×12 · 144 beads');

  // Every bead starts in a hole of the other color, so one tap picks up a whole color; all of it fits in the tray.
  const bead = await page.evaluate(() => window.__bs.P.game.beads.findIndex((b, i) => b && !window.__bs.P.game.isLocked(i)));
  let p = await cellPoint(page, bead);
  await page.mouse.click(p.x, p.y);
  const picked = await page.evaluate(() => window.__bs.P.game.selCount(window.__bs.P.sel));
  expect(picked).toBeGreaterThan(await page.evaluate(() => window.__bs.P.game.capacity));
  const trayY = await page.evaluate(() => window.__bs.P.tray.y + window.__bs.P.tray.h / 2);
  await page.mouse.click(200, trayY);
  expect(await page.evaluate(() => window.__bs.P.game.trayCount)).toBe(picked);
  await expect(page.locator('#trayLabel')).toHaveText(new RegExp(`^Tray ${picked} / ∞`));

  // Pick the tray's color up again and drop it into an empty hole of the other color.
  const slot = await page.evaluate(() => { const t = window.__bs.P.tray; return { x: t.ox + t.s / 2, y: t.oy + t.s / 2 }; });
  await page.mouse.click(slot.x, slot.y);
  const hole = await page.evaluate(() => {
    const g = window.__bs.P.game;
    return g.beads.findIndex((b, i) => b === 0 && g.target[i] && g.target[i] !== window.__bs.P.sel.color);
  });
  expect(hole).toBeGreaterThanOrEqual(0);
  p = await cellPoint(page, hole);
  await page.mouse.click(p.x, p.y);
  const placed = await page.evaluate((h) => { const g = window.__bs.P.game; return [g.beads[h] !== 0, g.beads[h] !== g.target[h]]; }, hole);
  expect(placed).toEqual([true, true]);

  // Hiding the menu turns everything off.
  await page.click('#backBtn');
  await page.click('#settingsBtn');
  await page.click('#devBtn');
  await page.click('#devHide');
  await expect(page.locator('#devRow')).toBeHidden();
  await page.click('#settingsClose');
  await expect(page.locator('#levels .card')).toHaveCount(SAMPLES.length);
  const dev = await page.evaluate(() => JSON.parse(sessionStorage.getItem('bs-dev')));
  expect(dev).toEqual({ unlocked: false, infiniteTray: false, perf: false, testBoards: false, anyHole: false });
});

test('developer mode lasts for the session only', async ({ page, context }) => {
  await page.click('#settingsBtn');
  for (let k = 0; k < 5; k++) await page.click('#versionInfo');
  await expect(page.locator('#devRow')).toBeVisible();
  await page.reload(); // same session: still on
  await page.click('#settingsBtn');
  await expect(page.locator('#devRow')).toBeVisible();
  const fresh = await context.newPage(); // a new session starts without it
  await fresh.goto('/');
  await fresh.waitForFunction(() => window.__bs && document.querySelectorAll('#levels .card').length > 0);
  await fresh.click('#settingsBtn');
  await expect(fresh.locator('#devRow')).toBeHidden();
  await fresh.close();
});

/** Run an action that reloads the page, and wait until the library is back. */
async function reloadsAfter(page, action) {
  await Promise.all([page.waitForEvent('load'), action()]);
  await page.waitForFunction(() => window.__bs && document.querySelectorAll('#levels .card').length > 0);
}

test('saves: export as text and file, reset progress, import, reset everything', async ({ page }) => {
  // Play one move on the heart so there is progress to export.
  await page.locator('#levels .card', { hasText: 'Little heart' }).click();
  await expect(page.locator('#play')).toHaveClass(/active/);
  const bead = await page.evaluate(() => { const g = window.__bs.P.game; return g.beads.findIndex((b, i) => b && !g.isLocked(i)); });
  const p = await cellPoint(page, bead);
  await page.mouse.click(p.x, p.y);
  const trayY = await page.evaluate(() => window.__bs.P.tray.y + window.__bs.P.tray.h / 2);
  await page.mouse.click(200, trayY);
  await page.click('#backBtn');
  const played = () => page.evaluate(async () => !!(await window.__bs.store.getBytes('S_' + window.__bs.metas.find((m) => m.name === 'Little heart').id)));
  await expect.poll(played).toBe(true);

  await page.click('#settingsBtn');
  await page.click('#savesBtn');
  await expect(page.locator('#saves')).toHaveClass(/show/);
  await expect(page.locator('#saveFromMain')).toBeHidden(); // PR builds only
  await expect(page.locator('#saveDeletePr')).toBeHidden(); // developer mode only
  await page.click('#saveCopy');
  await expect(page.locator('#saveText')).toHaveValue(/^[A-Za-z0-9+/]{100,}=*$/);
  const download = page.waitForEvent('download');
  await page.click('#saveDownload');
  const file = await (await download).path();

  // Reset all progress asks in a popup; Cancel keeps it.
  await page.click('#saveResetProgress');
  await expect(page.locator('#confirm')).toHaveClass(/show/);
  await page.click('#confirmCancel');
  expect(await played()).toBe(true);
  await page.click('#saveResetProgress');
  await page.click('#confirmOk');
  await expect.poll(played).toBe(false);

  // Import the text back: the page reloads with the move restored.
  await page.click('#saveImportText');
  await expect(page.locator('#confirmText')).toContainText('4 pictures');
  await reloadsAfter(page, () => page.click('#confirmOk'));
  expect(await played()).toBe(true);

  // Reset everything, then upload the file.
  await page.click('#settingsBtn');
  await page.click('#savesBtn');
  await page.click('#saveResetAll');
  await reloadsAfter(page, () => page.click('#confirmOk'));
  await expect(page.locator('#levels .card')).toHaveCount(SAMPLES.length);
  expect(await played()).toBe(false);
  await page.click('#settingsBtn');
  await page.click('#savesBtn');
  await page.setInputFiles('#saveFile', file);
  await reloadsAfter(page, () => page.click('#confirmOk'));
  expect(await played()).toBe(true);

  // Bad text is refused without asking.
  await page.click('#settingsBtn');
  await page.click('#savesBtn');
  await page.fill('#saveText', 'hello');
  await page.click('#saveImportText');
  await expect(page.locator('#confirm')).not.toHaveClass(/show/);
  await expect(page.locator('#toast')).toHaveText("That isn't a Bead Sorter save");
});

test('start over: reshuffles, asks only after a move; untouched boards reshuffle on open', async ({ page }) => {
  const open = async () => {
    await page.locator('#levels .card', { hasText: 'Sunset' }).click();
    await expect(page.locator('#play')).toHaveClass(/active/);
  };
  const beads = () => page.evaluate(() => Array.from(window.__bs.P.game.beads).join(','));
  await open();
  const first = await beads();
  expect(await page.evaluate(() => window.__bs.P.layout)).toBe('groups');

  // Untouched: no question, just a new shuffle.
  await page.click('#resetBtn');
  await expect(page.locator('#resetConfirm')).not.toHaveClass(/show/);
  const second = await beads();
  expect(second).not.toBe(first);

  // Leaving and coming back without a move shuffles again.
  await page.click('#backBtn');
  await open();
  expect(await beads()).not.toBe(second);

  // After a move, the button asks first; Cancel keeps the board.
  const bead = await page.evaluate(() => {
    const g = window.__bs.P.game;
    for (let i = 0; i < g.beads.length; i++) if (g.beads[i] && !g.isLocked(i)) return i;
    return -1;
  });
  const p = await cellPoint(page, bead);
  await page.mouse.click(p.x, p.y);
  const trayY = await page.evaluate(() => window.__bs.P.tray.y + window.__bs.P.tray.h / 2);
  await page.mouse.click(200, trayY);
  expect(await page.evaluate(() => window.__bs.P.game.moves)).toBe(1);
  const played = await beads();
  await page.click('#resetBtn');
  await expect(page.locator('#resetConfirm')).toHaveClass(/show/);
  await page.click('#resetCancel');
  await expect(page.locator('#resetConfirm')).not.toHaveClass(/show/);
  expect(await beads()).toBe(played);

  // A played board survives a reload; Start over throws it away.
  await page.click('#backBtn');
  await page.reload();
  await open();
  expect(await beads()).toBe(played);
  await page.click('#resetBtn');
  await page.click('#resetOk');
  await expect(page.locator('#resetConfirm')).not.toHaveClass(/show/);
  expect(await page.evaluate(() => [window.__bs.P.game.moves, window.__bs.P.game.trayCount])).toEqual([0, 0]);
});

test('import a pasted upscaled image', async ({ page }) => {
  // 4x4 two-color checker upscaled 3x → the editor opens with a 4x4 result; Add saves it.
  await page.evaluate(async () => {
    const cv = document.createElement('canvas');
    cv.width = 12; cv.height = 12;
    const ctx = cv.getContext('2d');
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      ctx.fillStyle = (x + y) % 2 ? '#ff0000' : '#0000ff';
      ctx.fillRect(x * 3, y * 3, 3, 3);
    }
    const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
    await window.__bs.importFiles([new File([blob], 'checker.png', { type: 'image/png' })]);
  });
  await expect(page.locator('#importer')).toHaveClass(/active/);
  await expect(page.locator('#impName')).toHaveValue('checker');
  await expect(page.locator('#impStats')).toHaveText(/^4×4 · 16 beads · 2 colors/);
  await expect(page.locator('.imp-simple .imp-grid-info')).toHaveText(/clean 3× upscale/);
  await expect(page.locator('#impGridSeg button.on')).toHaveText('Auto');
  await expect(page.locator('#impQueue')).toBeHidden(); // single picture: no bulk controls
  await page.click('#impAdd');
  await expect(page.locator('#menu')).toHaveClass(/active/);
  const name = await page.evaluate(() => { const m = window.__bs.metas[0]; return `${m.name} ${m.w}x${m.h} ${m.colors}`; });
  expect(name).toBe('checker 4x4 2');
  await expect(page.locator('#levels .card')).toHaveCount(SAMPLES.length + 1);
});

test('import editor: fit a JPEG grid, remove the background, reduce colors', async ({ page }) => {
  // 10x9 picture on a light background, enlarged 7.3x without smoothing and saved as a low-quality JPEG.
  await page.evaluate(async () => {
    const art = [
      '..........',
      '...kkkk...',
      '..kyyyyk..',
      '.kyykykyk.',
      '.kyyyyyyk.',
      '.kyrkkryk.',
      '..kyyyyk..',
      '...kkkk...',
      '..........',
    ];
    const pal = { '.': '#f4f1ea', k: '#2b2233', y: '#ffd23f', r: '#f07090' };
    const small = document.createElement('canvas');
    small.width = 10; small.height = 9;
    const c = small.getContext('2d');
    art.forEach((row, y) => [...row].forEach((ch, x) => { c.fillStyle = pal[ch]; c.fillRect(x, y, 1, 1); }));
    const cv = document.createElement('canvas');
    cv.width = 73; cv.height = 65;
    const ctx = cv.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(small, 0, 0, cv.width, cv.height);
    const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.5));
    await window.__bs.importFiles([new File([blob], 'face.jpg', { type: 'image/jpeg' })]);
  });
  await expect(page.locator('#importer')).toHaveClass(/active/);
  await expect(page.locator('#impStats')).toHaveText(/^10×9 · 90 beads · 4 colors/);

  // Simple mode: the background switch uses the pre-picked border color and trims the margin.
  const panel = await page.locator('#impPanel').boundingBox();
  await page.locator('#impBgOn').check();
  await expect(page.locator('#impStats')).toHaveText(/^8×7 · \d+ beads · 3 colors/);
  expect(await page.locator('#impPanel').boundingBox()).toEqual(panel); // the panel never changes size
  await page.locator('#impBgOn').uncheck();
  await expect(page.locator('#impStats')).toHaveText(/^10×9 /);

  // Advanced settings
  await page.click('#impMore');
  await expect(page.locator('#impPx')).toHaveValue(/^7\.[23]/);
  await page.locator('#impSquare').uncheck();
  await expect(page.locator('#impPyRow')).toBeVisible();
  await page.locator('#impSquare').check();
  await expect(page.locator('#impPyRow')).toBeHidden(); // square cells: one size, no height row
  expect(await page.locator('#impPanel').boundingBox()).toEqual(panel);

  // Background: the light border is pre-picked; "Outside" removes it and trims the margin.
  await page.click('#impTabs button[data-t=bg]');
  await expect(page.locator('#impBgColors .chip')).toHaveCount(1);
  await page.click('#impBgMode button[data-m=edges]');
  await expect(page.locator('#impStats')).toHaveText(/^8×7 · \d+ beads · 3 colors/);

  // Colors: cap at 2.
  await page.click('#impTabs button[data-t=colors]');
  await page.locator('.imp-adv .imp-max').fill('2');
  await expect(page.locator('#impStats')).toHaveText(/· 2 colors/);
  await expect(page.locator('#impPal')).toHaveAttribute('data-count', '2');
  await page.click('#impView button[data-v=beads]');

  // Grid: "Every pixel" turns the fit off, Auto brings it back.
  await page.click('#impTabs button[data-t=grid]');
  await page.click('#impGridPixels');
  await expect(page.locator('#impStats')).toHaveText(/^\d+×\d+ · /);
  await expect(page.locator('#impStats')).not.toHaveText(/^8×7/);
  await page.click('#impGridAuto');
  await expect(page.locator('#impStats')).toHaveText(/^8×7 · /);

  await page.fill('#impName', 'Smiley');
  await page.click('#impAdd');
  await expect(page.locator('#menu')).toHaveClass(/active/);
  const meta = await page.evaluate(() => { const m = window.__bs.metas[0]; return `${m.name} ${m.w}x${m.h} ${m.colors}`; });
  expect(meta).toBe('Smiley 8x7 2');
});

test('import editor: bulk import shows every picture with shared settings', async ({ page }) => {
  await page.evaluate(async () => {
    // Three pictures on a white background and one without a plain background (warned about once removal is on)
    const files = [];
    for (const [i, color] of ['#3366ff', '#ff3366', '#33cc66', 'busy'].entries()) {
      const cv = document.createElement('canvas');
      cv.width = 8; cv.height = 8;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 8, 8);
      if (color === 'busy') {
        for (let k = 0; k < 64; k++) { ctx.fillStyle = ['#e33', '#3e3', '#33e', '#ee3'][(k * 7) % 4]; ctx.fillRect(k % 8, k >> 3, 1, 1); }
      } else { ctx.fillStyle = color; ctx.fillRect(2, 2, 4, 3); ctx.fillStyle = '#222'; ctx.fillRect(3, 3, 1, 1); }
      files.push(new File([await new Promise((r) => cv.toBlob(r, 'image/png'))], `pic${i + 1}.png`, { type: 'image/png' }));
    }
    await window.__bs.importFiles(files);
  });
  await expect(page.locator('#importer')).toHaveClass(/bulk/);
  await expect(page.locator('.imp-tile')).toHaveCount(4);
  await expect(page.locator('#impTitle')).toHaveText('4 pictures');
  await expect(page.locator('#impAdd')).toHaveText('Add 4');
  await expect(page.locator('.imp-tile').first().locator('.t-meta')).toHaveText('8×8 · 3 colors');

  // Shared: removing the background applies to all; the busy one gets a warning.
  await page.locator('#impBgOn').check();
  await expect(page.locator('.imp-tile').first().locator('.t-meta')).toHaveText('4×3 · 2 colors');
  await expect(page.locator('.imp-tile.warn')).toHaveCount(1);
  await expect(page.locator('.imp-tile').nth(3).locator('.t-note')).toHaveText('No plain background found');
  await expect(page.locator('#impQueueText')).toHaveText(/1 picture looks different/);

  // Tune the second picture on its own.
  await page.locator('.imp-tile').nth(1).click();
  await expect(page.locator('#importer')).toHaveClass(/tune/);
  await expect(page.locator('#impAdd')).toHaveText('Done');
  await expect(page.locator('#impStats')).toHaveText(/^4×3 · /);
  await page.locator('.imp-simple .imp-merge').fill('5');
  await expect(page.locator('#impPal')).toHaveAttribute('data-count', '2');
  await page.fill('#impName', 'Second');
  await page.click('#impAdd');
  await expect(page.locator('#importer')).toHaveClass(/bulk/);
  await expect(page.locator('.imp-tile').nth(1).locator('.t-note')).toHaveText('Tuned on its own');
  await expect(page.locator('.imp-tile').nth(1).locator('.t-name')).toHaveText('Second');

  // Leave the busy one out and add the rest.
  await page.locator('.imp-tile').nth(3).locator('input').uncheck();
  await expect(page.locator('#impAdd')).toHaveText('Add 3');
  await page.click('#impAdd');
  await expect(page.locator('#menu')).toHaveClass(/active/);
  await expect(page.locator('#levels .card')).toHaveCount(SAMPLES.length + 3);
  const names = await page.evaluate(() => window.__bs.metas.slice(0, 3).map((m) => `${m.name} ${m.w}x${m.h} ${m.colors}`));
  expect(names).toEqual(['pic3 4x3 2', 'Second 4x3 2', 'pic1 4x3 2']);
});

test('import editor: a large bulk import keeps its tiles full size', async ({ page }) => {
  await page.evaluate(async () => {
    const files = [];
    for (let i = 0; i < 40; i++) {
      const cv = document.createElement('canvas');
      cv.width = 6; cv.height = 6;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 6, 6); ctx.fillStyle = `hsl(${i * 9},70%,50%)`; ctx.fillRect(1, 1, 4, 4);
      files.push(new File([await new Promise((r) => cv.toBlob(r, 'image/png'))], `p${i}.png`, { type: 'image/png' }));
    }
    await window.__bs.importFiles(files);
  });
  await expect(page.locator('.imp-tile')).toHaveCount(40);
  await expect(page.locator('#impAdd')).toHaveText('Add 40');
  const tile = page.locator('.imp-tile').last();
  await tile.scrollIntoViewIfNeeded();
  const box = await tile.boundingBox();
  expect(box.height).toBeGreaterThan(box.width); // square picture plus its caption, not squashed
});

test('import editor: cancel adds nothing', async ({ page }) => {
  await page.evaluate(async () => {
    const cv = document.createElement('canvas');
    cv.width = 6; cv.height = 6;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#3366ff'; ctx.fillRect(0, 0, 6, 6); ctx.fillStyle = '#ffcc00'; ctx.fillRect(2, 2, 2, 2);
    const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
    await window.__bs.importFiles([new File([blob], 'tiny.png', { type: 'image/png' })]);
  });
  await expect(page.locator('#importer')).toHaveClass(/active/);
  await page.click('#impCancel');
  await expect(page.locator('#menu')).toHaveClass(/active/);
  await expect(page.locator('#levels .card')).toHaveCount(SAMPLES.length);
});
