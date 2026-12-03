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
  await expect(page.locator('#buildsRow')).toBeHidden();
  await page.locator('#optSound').uncheck();
  await page.click('#settingsClose');
  await expect(page.locator('#settings')).not.toHaveClass(/show/);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('bs-settings')));
  expect(saved.sound).toBe(false);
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

test('reroll menu reshuffles the open picture with the picked layout', async ({ page }) => {
  await page.locator('#levels .card', { hasText: 'Sunset' }).click();
  await expect(page.locator('#play')).toHaveClass(/active/);
  const beads = () => page.evaluate(() => Array.from(window.__bs.P.game.beads).join(','));
  const before = await beads();

  await page.click('#rerollBtn');
  await expect(page.locator('#rerollMenu')).toHaveClass(/show/);
  await expect(page.locator('#rerollList .btn')).toHaveCount(5);
  await page.locator('#rerollList .btn[data-layout="swap"]').click();
  expect(await page.evaluate(() => window.__bs.P.layout)).toBe('swap');
  await expect(page.locator('#rerollList .btn.current')).toHaveAttribute('data-layout', 'swap');
  const after = await beads();
  expect(after).not.toBe(before);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('bs-settings')));
  expect(saved.layout).toBe('swap');

  // A press on the board closes the menu without picking anything up.
  await page.mouse.click(200, 300);
  await expect(page.locator('#rerollMenu')).not.toHaveClass(/show/);
  expect(await page.evaluate(() => window.__bs.P.sel)).toBeNull();

  // The rerolled board is what gets saved.
  await page.click('#backBtn');
  await page.reload();
  await page.locator('#levels .card', { hasText: 'Sunset' }).click();
  await expect(page.locator('#play')).toHaveClass(/active/);
  expect(await beads()).toBe(after);
  expect(await page.evaluate(() => window.__bs.P.layout)).toBe('swap');
});

test('import a pasted upscaled image', async ({ page }) => {
  // 4x4 two-color checker upscaled 3x → expect a 4x4 level.
  const name = await page.evaluate(async () => {
    const cv = document.createElement('canvas');
    cv.width = 12; cv.height = 12;
    const ctx = cv.getContext('2d');
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      ctx.fillStyle = (x + y) % 2 ? '#ff0000' : '#0000ff';
      ctx.fillRect(x * 3, y * 3, 3, 3);
    }
    const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
    await window.__bs.importFiles([new File([blob], 'checker.png', { type: 'image/png' })]);
    const m = window.__bs.metas[0];
    return `${m.name} ${m.w}x${m.h} ${m.colors}`;
  });
  expect(name).toBe('checker 4x4 2');
  await expect(page.locator('#levels .card')).toHaveCount(SAMPLES.length + 1);
});
