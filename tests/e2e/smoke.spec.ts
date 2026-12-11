// End-to-end smoke test: boots the built app in Chromium and plays a few moves through the real UI.
// It reads game state through the `window.__bs` debug handle that main.ts exposes (typed in src/env.d.ts).
import { test, expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { Meta } from '../../src/core/types.ts';
import type { CellIndex } from '../../src/core/brand.ts';
import { TEST_BOARDS } from '../../src/core/test-boards.ts';
import { gif } from '../unit/anim-encode.ts';

const SAMPLES = ['Cactus', 'Little heart', 'Ringed planet', 'Sunset']; // untouched boards: alphabetical
const STARTERS = 'Built-in';

/** On the menu, open a folder (from any folder or from all folders). */
async function openFolder(page: Page, folder: string) {
  const here = await page.evaluate(() => document.getElementById('menu')!.classList.contains('in-folder') &&
    document.getElementById('folderName')!.textContent);
  if (here === folder) return;
  if (here !== false) await page.click('#folderBack');
  await page.locator('#levels .fcard', { hasText: folder }).click();
  await expect(page.locator('#folderName')).toHaveText(folder);
}

/** Wait until the saved library says the board has been played (its game state is written just before). */
async function savedStarted(page: Page, name: string) {
  await expect.poll(() => page.evaluate(async (name) =>
    (((await window.__bs.store.getJSON('meta')) || []) as Meta[]).find((m) => m.name === name)?.started, name)).toBe(true);
}

/** On the menu, open a board in a folder. */
async function openBoard(page: Page, name: string, folder = STARTERS) {
  await openFolder(page, folder);
  await page.locator('#levels .card', { hasText: name }).click();
  await expect(page.locator('#play')).toHaveClass(/active/);
}

/** Screen position of board cell i, from the live view transform. */
function cellPoint(page: Page, i: number) {
  return page.evaluate((i) => {
    const { P } = window.__bs;
    const w = P.game.w, v = P.view;
    return { x: v.tx + ((i % w) + 0.5) * v.scale, y: v.ty + (Math.floor(i / w) + 0.5) * v.scale };
  }, i);
}

/** Waits until the view stops moving (a press stops the opening zoom where it is, so aim only once it's still). */
function viewStill(page: Page) {
  return expect.poll(() => page.evaluate(() => !window.__bs.P.viewAnim && !window.__bs.P.vel), { timeout: 20_000 }).toBe(true);
}

/** Holds the mouse down at pt until the long press has acted (the selection's cells read `cells`), then lets go.
 * A fixed wait races the long-press timer on a slow machine, where the release can be handled first. */
async function longPress(page: Page, pt: { x: number; y: number }, cells: number[]) {
  await page.mouse.move(pt.x, pt.y);
  await page.mouse.down();
  await expect.poll(() => page.evaluate(() => {
    const sel = window.__bs.P.sel as { cells?: Int32Array } | null;
    return sel?.cells ? [...sel.cells] : null;
  }), { timeout: 20_000 }).toEqual(cells);
  await page.mouse.up();
}

/** Page errors and console errors of each test's page: the test fails if there are any. */
const pageErrors = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  pageErrors.set(page, errors);
  await page.goto('/');
  await page.waitForFunction(() => window.__bs && document.querySelectorAll('#levels .fcard').length > 0);
});

test.afterEach(async ({ page }) => {
  expect(pageErrors.get(page)).toEqual([]);
});

test('library shows the starter pictures', async ({ page }) => {
  await expect(page.locator('#levels .fcard')).toHaveCount(1);
  await expect(page.locator('#levels .fcard .name')).toHaveText(STARTERS);
  await expect(page.locator('#levels .fcard .meta')).toHaveText('4 pictures · 0 done');
  await expect(page.locator('#levels .fcard .fthumbs img')).toHaveCount(4);
  await openFolder(page, STARTERS);
  await expect(page.locator('#folderCount')).toHaveText('4 pictures · 0 done');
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
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('bs-settings')!));
  expect(saved.sound).toBe(false);
  expect(saved.beadShape).toBe('square');
  expect(saved.symbols).toBe('similar');
});

test.describe('graphics settings', () => {
  test.use({ deviceScaleFactor: 2 });
  const canvasRatio = (page: Page) => page.evaluate(() => { const c = document.getElementById('gl') as HTMLCanvasElement; return c.width / c.clientWidth; });

  test('presets and advanced controls set frame rate and resolution', async ({ page }) => {
    await page.click('#settingsBtn');
    await expect(page.locator('#gfxPreset button.on')).toHaveText('Medium'); // default
    await expect(page.locator('#gfxSummary')).toHaveText('60 fps · 100%'); // Medium targets 2x, this screen's native
    await expect(page.locator('#gfxAdv')).toBeHidden();
    await page.click('#gfxPreset button[data-preset="low"]');
    await expect(page.locator('#gfxPreset button.on')).toHaveText('Low');
    await expect(page.locator('#gfxSummary')).toHaveText('30 fps · 50%');
    let saved = await page.evaluate(() => JSON.parse(localStorage.getItem('bs-settings')!));
    expect(saved.gfx).toBe('low');

    await page.click('#gfxAdvBtn');
    await expect(page.locator('#gfxAdv')).toBeVisible();
    await expect(page.locator('#resInfo')).toHaveText(/^50% · \d+×\d+ pixels$/);
    await page.locator('#optRes').fill('2'); // slider stops: 25, 30, 33.3, ... (core/graphics.ts RES_STEPS)
    await expect(page.locator('#resInfo')).toHaveText(/^33% · /);
    await page.locator('#optRes').fill('11'); // 80%
    await expect(page.locator('#gfxPreset button.on')).toHaveCount(0);
    await expect(page.locator('#gfxSummary')).toHaveText('Custom · 30 fps · 80%');
    saved = await page.evaluate(() => JSON.parse(localStorage.getItem('bs-settings')!));
    expect([saved.gfx, saved.fps, saved.res]).toEqual(['custom', 30, 0.8]);

    // The board canvas renders at the chosen fraction of the screen's pixel density.
    await page.click('#settingsClose');
    await openBoard(page, 'Cactus');
    await expect.poll(() => canvasRatio(page)).toBeCloseTo(1.6, 1);
    await page.click('#backBtn');
    await page.click('#settingsBtn');
    await expect(page.locator('#gfxAdv')).toBeVisible(); // custom values open the advanced panel
    await page.click('#gfxPreset button[data-preset="high"]');
    await page.click('#settingsClose');
    await openBoard(page, 'Cactus');
    await expect.poll(() => canvasRatio(page)).toBeCloseTo(2, 1);
  });
});

test('play: select, move to tray, place in a hole, undo, back to menu', async ({ page }) => {
  await openBoard(page, 'Little heart');
  await expect(page.locator('#levelName')).toHaveText('Little heart');
  await expect(page.locator('#progressText')).toHaveText(/%$/);

  // Tap a movable bead: it and its same-color neighbours get selected.
  const first = await page.evaluate(() => {
    const g = window.__bs.P.game;
    for (let i = 0; i < g.beads.length; i++) if (g.beads[i] && !g.isLocked(i as CellIndex)) return i;
    return -1;
  });
  expect(first).toBeGreaterThanOrEqual(0);
  await viewStill(page);
  let p = await cellPoint(page, first);

  // Long-press picks up exactly one bead; tapping empty space clears it.
  await longPress(page, p, [first]);
  expect(await page.evaluate(() => window.__bs.P.game.selCount(window.__bs.P.sel))).toBe(1);
  // A long press on another loose bead of the same color adds it.
  const same = await page.evaluate((f) => {
    const g = window.__bs.P.game;
    return g.beads.findIndex((b, i) => i !== f && b === g.beads[f] && !g.isLocked(i as CellIndex));
  }, first);
  expect(same).toBeGreaterThanOrEqual(0);
  const q = await cellPoint(page, same);
  await longPress(page, q, [first, same]);
  expect(await page.evaluate(() => [...(window.__bs.P.sel as { cells: Int32Array }).cells])).toEqual([first, same]);
  // A long press on a lifted bead puts just that one down.
  await longPress(page, q, [first]);
  expect(await page.evaluate(() => [...(window.__bs.P.sel as { cells: Int32Array }).cells])).toEqual([first]);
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
        if (g.beads[b] === g.target[hole] && !g.isLocked(b as CellIndex)) return { hole, bead: b, before: g.correctTotal };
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
  await expect(page.locator('#folderName')).toHaveText(STARTERS); // back to the picture's folder
  await savedStarted(page, 'Little heart');
  await page.reload();
  await expect(page.locator('#levels .fcard')).toHaveCount(1);
  await openBoard(page, 'Little heart');
  expect(await page.evaluate(() => window.__bs.P.game.trayCount)).toBeGreaterThan(0);
});

test('play: the decision borders map (GPU) agrees with real tap decisions', async ({ page }) => {
  // CI renders WebGL in software, where every redraw of the map takes a while and holds up the page.
  test.setTimeout(90_000);
  const slow = { timeout: 20_000 };
  await page.addInitScript(() => {
    sessionStorage.setItem('bs-dev', JSON.stringify({ unlocked: true }));
    sessionStorage.setItem('bs-dev-tap', JSON.stringify({ show: true }));
  });
  await page.goto('/');
  await openBoard(page, 'Ringed planet');
  const compare = () => page.evaluate(() => {
    const { P, tap } = window.__bs, key = tap.real;
    let same = 0, bad = 0;
    for (let y = P.boardRect.y + 3; y < P.tray.y + tap.trayBandPx(); y += 11) {
      for (let x = 3; x < innerWidth; x += 11) {
        const gpu = tap.map(x, y);
        if (gpu === null) continue;
        if (key(x, y) === gpu) { same++; continue; }
        // A sample right on a border may land on either side of it: one pixel's rounding.
        if (![[-1.5, 0], [1.5, 0], [0, -1.5], [0, 1.5]].some(([dx, dy]) => key(x + dx!, y + dy!) === gpu)) bad++;
      }
    }
    return { same, bad };
  });
  await expect.poll(async () => (await compare()).same, slow).toBeGreaterThan(500);
  await expect.poll(async () => (await compare()).bad, slow).toBe(0); // once the map has redrawn
  // With a selection held: drops, put-down and the tray band.
  const i = await page.evaluate(() => {
    const g = window.__bs.P.game;
    for (let i = 0; i < g.w * g.h; i++) if (g.beads[i] && g.beads[i] !== g.target[i]) return i;
    return -1;
  });
  // A press stops the opening zoom, so wait until the view is still before aiming at a cell.
  const still = () => expect.poll(() => page.evaluate(() => !window.__bs.P.viewAnim && !window.__bs.P.vel), slow)
    .toBe(true);
  await still();
  const p = await cellPoint(page, i);
  await page.mouse.click(p.x, p.y);
  await expect.poll(() => page.evaluate(() => window.__bs.P.sel !== null), slow).toBe(true);
  await page.waitForTimeout(200);
  await expect.poll(async () => (await compare()).bad, slow).toBe(0); // once the map has redrawn
  // The long-press map: adding beads of the selection's color and putting one of its own down keep the selection.
  await page.evaluate(() => window.__bs.tap.long(true));
  await page.waitForTimeout(300);
  await expect.poll(async () => (await compare()).bad, slow).toBe(0); // once the map has redrawn
  await page.evaluate(() => window.__bs.tap.long(false));
  // Send the selection to the tray, which empties its holes, and pick up a bead that fits one of them.
  await page.mouse.click(200, await page.evaluate(() => window.__bs.P.tray.y + window.__bs.P.tray.h / 2));
  const fit = await page.evaluate(() => {
    const g = window.__bs.P.game;
    const h = g.beads.findIndex((b, h) => !b && g.target[h]! > 0);
    return { h, bead: g.beads.findIndex((b, i) => b === g.target[h] && b !== g.target[i]) };
  });
  expect(fit.h).toBeGreaterThanOrEqual(0);
  expect(fit.bead).toBeGreaterThanOrEqual(0);
  await page.keyboard.press('Escape'); // beads the tray had no room for stay selected
  await still();
  const q = await cellPoint(page, fit.bead);
  await page.mouse.click(q.x, q.y);
  await expect.poll(() => page.evaluate(() => window.__bs.P.sel?.src), slow).toBe('board');
  // Zoomed far out with that hole's row just above the tray: the strip within the aim margin of the tray's edge
  // belongs to the tray, even the hole.
  const bottom = await page.evaluate((h) => {
    const { P } = window.__bs, v = P.view, g = P.game, hx = h % g.w, hy = (h - hx) / g.w;
    v.scale = 4; v.tx = 20; v.ty = P.tray.y - (hy + 1) * v.scale;
    return { x: v.tx + (hx + 0.5) * v.scale, y: P.tray.y - 0.5 * v.scale };
  }, fit.h);
  await page.waitForTimeout(300);
  expect(await page.evaluate(({ x, y }) => window.__bs.tap.real(x, y), bottom)).toBe('tray');
  await expect.poll(async () => (await compare()).bad, slow).toBe(0); // once the map has redrawn
  const strip = await page.evaluate(() => {
    const { P, tap } = window.__bs, out: string[] = [];
    for (let y = P.tray.y - 14; y < P.tray.y; y += 1) {
      for (let x = 20; x < 20 + P.game.w * 4; x += 2) {
        const gpu = tap.map(x, y), cpu = tap.real(x, y);
        if (gpu !== null && cpu !== gpu && ![[-1.5, 0], [1.5, 0], [0, -1.5], [0, 1.5]]
          .some(([dx, dy]) => tap.real(x + dx!, y + dy!) === gpu)) out.push(`${x},${y}: ${cpu} vs ${gpu}`);
      }
    }
    return out;
  });
  expect(strip).toEqual([]);
});

test.describe('touch', () => {
  test.use({ hasTouch: true });
  test('play: a touch that just misses a hole still drops into it; a mouse click doesn\'t', async ({ page }) => {
    await openBoard(page, 'Little heart');
    // Empty a hole in the board's left column: pick up a loose bead there (it leaves first) and send it to the tray.
    const edge = await page.evaluate(() => {
      const g = window.__bs.P.game;
      for (let y = 0; y < g.h; y++) {
        const i = y * g.w;
        if (g.beads[i] && !g.isLocked(i as CellIndex)) return i;
      }
      return -1;
    });
    expect(edge).toBeGreaterThanOrEqual(0);
    let p = await cellPoint(page, edge);
    await page.mouse.click(p.x, p.y);
    const trayY = await page.evaluate(() => window.__bs.P.tray.y + window.__bs.P.tray.h / 2);
    await page.mouse.click(200, trayY);
    const bead = await page.evaluate((h) => {
      const g = window.__bs.P.game;
      return g.beads[h] ? -1 : g.beads.findIndex((b, i) => b === g.target[h] && !g.isLocked(i as CellIndex));
    }, edge);
    expect(bead).toBeGreaterThanOrEqual(0);
    p = await cellPoint(page, bead);
    await page.mouse.click(p.x, p.y);
    // Tap just left of the board, a fifth of a bead past the hole's edge: the beads still go into the hole.
    const before = await page.evaluate(() => window.__bs.P.game.correctTotal);
    const miss = await page.evaluate((h) => {
      const { P } = window.__bs, v = P.view;
      return { x: v.tx - 0.2 * v.scale, y: v.ty + (Math.floor(h / P.game.w) + 0.5) * v.scale };
    }, edge);
    expect(miss.x).toBeGreaterThan(0);
    // A mouse click is precise: the same miss only puts the selection down.
    await page.mouse.click(miss.x, miss.y);
    expect(await page.evaluate(() => window.__bs.P.sel)).toBeNull();
    expect(await page.evaluate((h) => window.__bs.P.game.beads[h], edge)).toBe(0);
    await page.mouse.click(p.x, p.y);
    // A finger's near miss is corrected.
    await page.touchscreen.tap(miss.x, miss.y);
    await expect.poll(() => page.evaluate((h) => window.__bs.P.game.beads[h], edge)).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.__bs.P.game.correctTotal)).toBeGreaterThan(before);
  });
});

test('developer menu: unlock, test boards, infinite tray, wrong-color moves, perf overlay', async ({ page }) => {
  await page.click('#settingsBtn');
  await expect(page.locator('#devRow')).toBeHidden();
  for (let k = 0; k < 5; k++) await page.click('#versionInfo');
  await expect(page.locator('#devRow')).toBeVisible();
  await page.click('#devBtn');
  await expect(page.locator('#dev')).toHaveClass(/show/);
  await expect(page.locator('#buildsRow')).toBeVisible(); // on the web, the PR list links to the preview pages
  await expect(page.locator('#devBoards')).toHaveCount(0); // the Debug folder simply shows in developer mode
  for (const id of ['#devTray', '#devAnyHole', '#devPerf']) await page.locator(id).check();
  // Tap correction's tuning: its own screen of sliders that last for the session; Back returns to the menu.
  await page.locator('#devTapShow').check();
  await page.click('#devTapBtn');
  await expect(page.locator('#devTapScreen')).toHaveClass(/show/);
  await expect(page.locator('#devTapPreview table')).toHaveCount(2); // the borders preview
  const lone = page.locator('#devTapPreview table').first().locator('tbody tr').first().locator('td').nth(1);
  await expect(lone).toHaveText(/^\+0\.\d\d$/); // a lone bead reaches a little into a group
  await page.locator('#devTap input[data-k=reachMm]').fill('3');
  await expect(page.locator('#devTap input[data-k=reachMm] + output')).toHaveText('3 mm');
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('bs-dev-tap')!)))
    .toMatchObject({ reachMm: 3, show: true });
  await page.click('#devTapBack');
  await expect(page.locator('#dev')).toHaveClass(/show/);
  await page.locator('#devTapShow').uncheck(); // the decisions map is slow in software WebGL
  await page.locator('#devTapMouse').check();
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('bs-dev-tap')!)))
    .toMatchObject({ show: false, mouse: true });
  // Game feel: live sliders for timings, levels and haptics; only changed values are kept; Reset clears them.
  await page.click('#devFeelBtn');
  await expect(page.locator('#devFeelScreen')).toHaveClass(/show/);
  // Each section starts collapsed; opening one shows its sliders, and its summary counts the changed values.
  await expect(page.locator('#devFeel input[data-k=launchSteady]')).toBeHidden();
  await page.locator('#devFeel summary', { hasText: 'Launch pacing' }).click();
  await page.locator('#devFeel summary', { hasText: 'Selection lift' }).click();
  await page.locator('#devFeel input[data-k=launchSteady]').fill('0.05');
  await expect(page.locator('#devFeel summary', { hasText: 'Launch pacing' })).toContainText('1 changed');
  await expect(page.locator('#devFeel input[data-k=launchSteady] + output')).toHaveText('50 ms');
  await page.locator('#devFeel select[data-k=outlineTiming]').selectOption('end');
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('bs-dev-feel')!)))
    .toEqual({ launchSteady: 0.05, outlineTiming: 'end' });
  await page.click('#devFeelReset');
  expect(await page.evaluate(() => sessionStorage.getItem('bs-dev-feel'))).toBe('{}');
  await page.click('#devFeelBack');
  await expect(page.locator('#dev')).toHaveClass(/show/);
  // Tray size: the formula's sliders, with a preview of start + slots per color; Reset clears them.
  await page.click('#devTraySizeBtn');
  await expect(page.locator('#devTraySizeScreen')).toHaveClass(/show/);
  const row100 = page.locator('#devTraySizePreview tr').filter({ has: page.locator('th', { hasText: /^100$/ }) });
  await expect(row100).toContainText('8 + 2');
  await page.locator('#devTraySize input[data-k=minStart]').fill('40');
  await expect(page.locator('#devTraySize input[data-k=minStart] + output')).toHaveText('40 slots');
  await expect(row100.locator('td').first()).toHaveText('40 + 10');
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('bs-dev-tray')!))).toEqual({ minStart: 40 });
  await page.click('#devTraySizeReset');
  expect(await page.evaluate(() => sessionStorage.getItem('bs-dev-tray'))).toBe('{}');
  await page.click('#devTraySizeBack');
  await expect(page.locator('#dev')).toHaveClass(/show/);
  await page.click('#devClose');
  await page.click('#settingsClose');

  // Test boards get their own protected Debug folder, built from the code.
  await expect(page.locator('#levels .fcard .name')).toHaveText([STARTERS, 'Debug'], { timeout: 20000 });
  await openFolder(page, 'Debug');
  await expect(page.locator('#levels .card')).toHaveCount(TEST_BOARDS.length);
  const checker = page.locator('#levels .card', { hasText: 'Checkerboard' });
  // Untouched protected boards have nothing to reset: no ⋯ menu on the card or the folder.
  await expect(checker.locator('.more')).toHaveCount(0);
  await expect(page.locator('#folderMore')).toBeHidden();
  await checker.click();
  await expect(page.locator('#play')).toHaveClass(/active/);
  await expect(page.locator('#perf')).toBeVisible();
  await expect(page.locator('#perf')).toContainText('board 12×12 · 144 beads');

  // Every bead starts in a hole of the other color, so one tap picks up a whole color; all of it fits in the tray.
  const bead = await page.evaluate(() => window.__bs.P.game.beads.findIndex((b, i) => !!b && !window.__bs.P.game.isLocked(i as CellIndex)));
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
    return g.beads.findIndex((b, i) => b === 0 && !!g.target[i] && g.target[i] !== window.__bs.P.sel!.color);
  });
  expect(hole).toBeGreaterThanOrEqual(0);
  p = await cellPoint(page, hole);
  await page.mouse.click(p.x, p.y);
  const placed = await page.evaluate((h) => { const g = window.__bs.P.game; return [g.beads[h] !== 0, g.beads[h] !== g.target[h]]; }, hole);
  expect(placed).toEqual([true, true]);

  // A Debug board asks inline: Reset progress in the ⋯ menu turns into Cancel / Reset progress rows that fit the menu.
  await page.click('#playMore');
  await page.click('#playMenu [data-a=reset]');
  await expect(page.locator('#popover')).not.toHaveClass(/show/);
  await expect(page.locator('#playMenu [data-a=reset]')).toBeHidden();
  const menuBox = (await page.locator('#playMenu').boundingBox())!;
  for (const b of await page.locator('#playMenu .inline-confirm .btn').all()) {
    const r = (await b.boundingBox())!;
    expect(r.x).toBeGreaterThanOrEqual(menuBox.x);
    expect(r.x + r.width).toBeLessThanOrEqual(menuBox.x + menuBox.width + 0.5);
    expect(await b.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  }
  await page.click('#playMenu .inline-confirm .ic-ok');
  await expect(page.locator('#playMenu')).toBeHidden();
  await expect(page.locator('#playMenu [data-a=reset]')).toBeAttached();
  expect(await page.evaluate(() => window.__bs.P.game.moves)).toBe(0);
  await expect(page.locator('#undoText')).toHaveText('Progress reset');

  // Hiding the menu turns everything off.
  await page.click('#backBtn');
  await page.click('#settingsBtn');
  await page.click('#devBtn');
  await page.click('#devHide');
  await expect(page.locator('#devRow')).toBeHidden();
  await page.click('#settingsClose');
  await expect(page.locator('#levels .fcard .name')).toHaveText([STARTERS]); // the Debug folder is gone
  expect(await page.evaluate(() => window.__bs.metas.length)).toBe(SAMPLES.length);
  const dev = await page.evaluate(() => JSON.parse(sessionStorage.getItem('bs-dev')!));
  expect(dev).toEqual({ unlocked: false, infiniteTray: false, perf: false, anyHole: false, layout: 'blobs' });
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('bs-dev-tap')!)))
    .toMatchObject({ reachMm: 4, show: false, mouse: false });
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
  await fresh.waitForFunction(() => window.__bs && document.querySelectorAll('#levels .fcard').length > 0);
  await fresh.click('#settingsBtn');
  await expect(fresh.locator('#devRow')).toBeHidden();
  await fresh.close();
});

/** Run an action that reloads the page, and wait until the library is back. */
async function reloadsAfter(page: Page, action: () => Promise<unknown>) {
  await Promise.all([page.waitForEvent('load'), action()]);
  await page.waitForFunction(() => window.__bs && document.querySelectorAll('#levels .fcard').length > 0);
}

test('saves: export as text and file, reset progress, import, delete everything, undo', async ({ page }) => {
  // Play one move on the heart so there is progress to export.
  await openBoard(page, 'Little heart');
  const bead = await page.evaluate(() => { const g = window.__bs.P.game; return g.beads.findIndex((b, i) => !!b && !g.isLocked(i as CellIndex)); });
  const p = await cellPoint(page, bead);
  await page.mouse.click(p.x, p.y);
  const trayY = await page.evaluate(() => window.__bs.P.tray.y + window.__bs.P.tray.h / 2);
  await page.mouse.click(200, trayY);
  await page.click('#backBtn');
  const played = () => page.evaluate(async () => !!(await window.__bs.store.getBytes('S_' + window.__bs.metas.find((m) => m.name === 'Little heart')!.id)));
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
  await expect(page.locator('#undoText')).toHaveText('Progress reset on every picture');
  await page.click('#undoLast');
  await expect.poll(played).toBe(true);
  await page.click('#saveResetProgress');
  await page.click('#confirmOk');
  await expect.poll(played).toBe(false);

  // Import the text back: the page reloads with the move restored.
  await page.click('#saveImportText');
  await expect(page.locator('#confirmText')).toContainText('4 pictures');
  await reloadsAfter(page, () => page.click('#confirmOk'));
  expect(await played()).toBe(true);

  // Delete everything: after the reload, Undo puts every save back (another reload).
  await page.click('#settingsBtn');
  await page.click('#savesBtn');
  await expect(page.locator('#saveResetAll')).toHaveText('Delete everything');
  await page.click('#saveResetAll');
  await reloadsAfter(page, () => page.click('#confirmOk'));
  await expect(page.locator('#levels .fcard .name')).toHaveText([STARTERS]);
  expect(await played()).toBe(false);
  await expect(page.locator('#undoText')).toHaveText('Deleted everything');
  await reloadsAfter(page, () => page.click('#undoLast'));
  expect(await played()).toBe(true);

  // Delete everything again, then upload the file.
  await page.click('#settingsBtn');
  await page.click('#savesBtn');
  await page.click('#saveResetAll');
  await reloadsAfter(page, () => page.click('#confirmOk'));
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

test('reset progress: one fixed seed, asks only after a move, undo; reshuffle and layouts only in developer mode', async ({ page }) => {
  const open = async () => {
    await openBoard(page, 'Sunset');
  };
  const beads = () => page.evaluate(() => Array.from(window.__bs.P.game.beads).join(','));
  await open();
  const first = await beads();
  const seed = () => page.evaluate(() => window.__bs.P.seed);
  expect(await page.evaluate(() => window.__bs.P.layout)).toBe('blobs');
  const fixed = await seed();

  // The ⋯ menu opens Settings over the game; the bead layout is not a player setting.
  await page.click('#playMore');
  await expect(page.locator('#playMenu [data-a=reset]')).toBeHidden(); // untouched: nothing to reset
  await expect(page.locator('#playMenu [data-a=reshuffle]')).toBeHidden(); // and no reshuffle outside developer mode
  await page.click('#playMenu [data-a=settings]');
  await expect(page.locator('#settings')).toHaveClass(/show/);
  await expect(page.locator('#play')).toHaveClass(/active/);
  await expect(page.locator('#settings select#devLayout, #settings #optLayout')).toHaveCount(0);
  await page.click('#settingsClose');

  // Leaving and coming back without a move gives the same board, and every board uses the same seed.
  await page.click('#backBtn');
  await openBoard(page, 'Cactus');
  expect(await seed()).toBe(fixed);
  await page.click('#backBtn');
  await open();
  expect(await beads()).toBe(first);

  // After a move, the button asks first in a popover; Cancel keeps the board.
  const bead = await page.evaluate(() => {
    const g = window.__bs.P.game;
    for (let i = 0; i < g.beads.length; i++) if (g.beads[i] && !g.isLocked(i as CellIndex)) return i;
    return -1;
  });
  const p = await cellPoint(page, bead);
  await page.mouse.click(p.x, p.y);
  const trayY = await page.evaluate(() => window.__bs.P.tray.y + window.__bs.P.tray.h / 2);
  await page.mouse.click(200, trayY);
  expect(await page.evaluate(() => window.__bs.P.game.moves)).toBe(1);
  const played = await beads();
  await page.click('#playMore');
  await expect(page.locator('#playMenu [data-a=reset]')).toHaveText('Reset progress');
  await page.click('#playMenu [data-a=reset]');
  await expect(page.locator('#playMenu')).toBeHidden(); // the popover asks by the ⋯ button instead
  await expect(page.locator('#popover')).toHaveClass(/show/);
  await expect(page.locator('#popoverOk')).toHaveText('Reset progress');
  await page.click('#popoverCancel');
  await expect(page.locator('#popover')).not.toHaveClass(/show/);
  expect(await beads()).toBe(played);

  // Reset progress, then Undo (bottom left, above the tray) brings the game back.
  await page.click('#playMore');
  await page.click('#playMenu [data-a=reset]');
  await page.click('#popoverOk');
  expect(await page.evaluate(() => window.__bs.P.game.moves)).toBe(0);
  expect(await beads()).toBe(first); // back to the same starting layout
  await expect(page.locator('#undoBar')).toBeVisible();
  const bar = (await page.locator('#undoBar').boundingBox())!;
  const trayTop = await page.evaluate(() => window.__bs.P.tray.y);
  expect(bar.y + bar.height).toBeLessThanOrEqual(trayTop);
  expect(bar.x).toBeLessThan(40);
  await page.click('#undoLast');
  await expect(page.locator('#undoBar')).toBeHidden();
  await expect.poll(beads).toBe(played);
  expect(await page.evaluate(() => window.__bs.P.game.moves)).toBe(1);

  // A played board survives a reload; Reset progress throws it away.
  await page.click('#backBtn');
  await savedStarted(page, 'Sunset');
  await page.reload();
  await open();
  expect(await beads()).toBe(played);
  await page.click('#playMore');
  await page.click('#playMenu [data-a=reset]');
  await page.click('#popoverOk');
  await expect(page.locator('#popover')).not.toHaveClass(/show/);
  expect(await page.evaluate(() => [window.__bs.P.game.moves, window.__bs.P.game.trayCount])).toEqual([0, 0]);
  expect(await beads()).toBe(first);

  // Developer mode: the bead layout picker, and Reshuffle (a random seed) on an untouched board.
  await page.click('#backBtn');
  await page.click('#settingsBtn');
  for (let k = 0; k < 5; k++) await page.click('#versionInfo');
  await page.click('#devBtn');
  await expect(page.locator('#devLayout')).toHaveValue('blobs');
  await page.selectOption('#devLayout', 'scattered');
  await page.click('#devClose');
  await page.click('#settingsClose');
  await open();
  expect(await page.evaluate(() => window.__bs.P.layout)).toBe('scattered'); // untouched boards take the new layout
  expect(await seed()).toBe(fixed);
  const scattered = await beads();
  await page.click('#playMore');
  await expect(page.locator('#playMenu [data-a=reset]')).toBeHidden();
  await page.click('#playMenu [data-a=reshuffle]');
  await expect(page.locator('#popover')).not.toHaveClass(/show/); // no question
  expect(await beads()).not.toBe(scattered);
  expect(await seed()).not.toBe(fixed);
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('bs-dev')!).layout)).toBe('scattered');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('bs-settings') || '{}').layout)).toBeUndefined();
});

test('import a pasted upscaled image', async ({ page }) => {
  // 4x4 two-color checker upscaled 3x → the editor opens with a 4x4 result; Add saves it.
  await page.evaluate(async () => {
    const cv = document.createElement('canvas');
    cv.width = 12; cv.height = 12;
    const ctx = cv.getContext('2d')!;
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      ctx.fillStyle = (x + y) % 2 ? '#ff0000' : '#0000ff';
      ctx.fillRect(x * 3, y * 3, 3, 3);
    }
    const blob = (await new Promise<Blob | null>((r) => cv.toBlob(r, 'image/png')))!;
    await window.__bs.importFiles([new File([blob], 'checker.png', { type: 'image/png' })]);
  });
  await expect(page.locator('#importer')).toHaveClass(/active/);
  await expect(page.locator('#impName')).toHaveValue('checker');
  await expect(page.locator('#impStats')).toHaveText(/^4×4 · 16 beads · 2 colors/);
  await expect(page.locator('.imp-simple .imp-grid-info')).toHaveText(/clean 3× upscale/);
  await expect(page.locator('#impGridSeg button.on')).toHaveText('Auto');
  await expect(page.locator('#impQueue')).toBeHidden(); // single picture: no bulk controls
  await expect(page.locator('#impFolderName')).toHaveText('Uploads');
  await page.click('#impAdd');
  await expect(page.locator('#menu')).toHaveClass(/active/);
  const name = await page.evaluate(() => { const m = window.__bs.metas[0]!; return `${m.name} ${m.w}x${m.h} ${m.colors}`; });
  expect(name).toBe('checker 4x4 2');
  await expect(page.locator('#folderName')).toHaveText('Uploads'); // one picture: the Uploads folder
  await expect(page.locator('#levels .card')).toHaveCount(1);
});

test('Add images menu: choose files, paste a picture or a link, no Paste button', async ({ page }) => {
  await expect(page.locator('#pasteBtn')).toHaveCount(0);
  const menu = page.locator('#addMenu'), box = page.locator('#pasteBox');
  await page.click('#addBtn');
  await expect(menu).toHaveClass(/show/);
  await expect(box).toHaveAttribute('contenteditable', 'true'); // long-press gets the system Paste menu, images too
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#addMenu label')]);
  expect(chooser.isMultiple()).toBe(true);
  // A tap outside closes it.
  await page.mouse.click(5, 300);
  await expect(menu).not.toHaveClass(/show/);
  await page.click('#addBtn');
  const paste = (fill: { text?: string; png?: boolean }) => box.evaluate(async (el, fill) => {
    const dt = new DataTransfer();
    if (fill.text) dt.setData('text/plain', fill.text);
    if (fill.png) {
      const cv = document.createElement('canvas');
      cv.width = 4; cv.height = 4;
      const ctx = cv.getContext('2d')!;
      ctx.fillStyle = '#00ff00'; ctx.fillRect(0, 0, 4, 4); ctx.fillStyle = '#ff00ff'; ctx.fillRect(0, 0, 2, 2);
      const blob = (await new Promise<Blob | null>((r) => cv.toBlob(r, 'image/png')))!;
      dt.items.add(new File([blob], 'image.png', { type: 'image/png' }));
    }
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, fill);
  // Text that isn't a link: says so and stays open.
  await paste({ text: 'hello' });
  await expect(page.locator('#toast')).toHaveText('Paste a picture, or a link to one');
  await expect(menu).toHaveClass(/show/);
  // A link to a picture: fetched and opened in the editor, named after the file.
  await page.route('https://example.com/art/frog.png', async (route) => {
    const body = await page.evaluate(async () => {
      const cv = document.createElement('canvas');
      cv.width = 2; cv.height = 2;
      const ctx = cv.getContext('2d')!;
      ctx.fillStyle = '#ff0000'; ctx.fillRect(0, 0, 2, 2); ctx.fillStyle = '#0000ff'; ctx.fillRect(0, 0, 1, 1);
      return cv.toDataURL('image/png').split(',')[1]!;
    });
    await route.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' },
      body: Buffer.from(body, 'base64') });
  });
  await box.evaluate((el) => { el.textContent = 'https://example.com/art/frog.png'; });
  await box.press('Enter');
  await expect(page.locator('#importer')).toHaveClass(/active/);
  await expect(page.locator('#impName')).toHaveValue('frog');
  await expect(menu).not.toHaveClass(/show/);
  await page.click('#impCancel');
  await expect(page.locator('#menu')).toHaveClass(/active/);
  // A pasted picture opens the import editor.
  await page.click('#addBtn');
  await paste({ png: true });
  await expect(page.locator('#importer')).toHaveClass(/active/);
  await expect(page.locator('#impStats')).toHaveText(/^4×4 · 16 beads · 2 colors/);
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
    const pal: Record<string, string> = { '.': '#f4f1ea', k: '#2b2233', y: '#ffd23f', r: '#f07090' };
    const small = document.createElement('canvas');
    small.width = 10; small.height = 9;
    const c = small.getContext('2d')!;
    art.forEach((row, y) => [...row].forEach((ch, x) => { c.fillStyle = pal[ch]!; c.fillRect(x, y, 1, 1); }));
    const cv = document.createElement('canvas');
    cv.width = 73; cv.height = 65;
    const ctx = cv.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(small, 0, 0, cv.width, cv.height);
    const blob = await new Promise<Blob>((r) => cv.toBlob((b) => r(b!), 'image/jpeg', 0.5));
    await window.__bs.importFiles([new File([blob], 'face.jpg', { type: 'image/jpeg' })]);
  });
  await expect(page.locator('#importer')).toHaveClass(/active/);
  await expect(page.locator('#impStats')).toHaveText(/^10×9 · 90 beads · 4 colors/);

  // Simple mode: the background switch uses the pre-picked border color and trims the margin.
  const panel = (await page.locator('#impPanel').boundingBox())!;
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
  await page.click('#impView button[data-v=pixels]');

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
  const meta = await page.evaluate(() => { const m = window.__bs.metas[0]!; return `${m.name} ${m.w}x${m.h} ${m.colors}`; });
  expect(meta).toBe('Smiley 8x7 2');
});

test('import editor: tap enclosed background away, keep art in the background color', async ({ page }) => {
  // A black frame on white with white inside it (shut in, so Outside can't reach it) and a red dot.
  await page.evaluate(async () => {
    const art = ['wwwwwww', 'wkkkkkw', 'wkwrwkw', 'wkwwwkw', 'wkwwwkw', 'wkkkkkw', 'wwwwwww'];
    const pal: Record<string, string> = { w: '#ffffff', k: '#222233', r: '#e04040' };
    const cv = document.createElement('canvas');
    cv.width = cv.height = 56;
    const c = cv.getContext('2d')!;
    art.forEach((row, y) => [...row].forEach((ch, x) => { c.fillStyle = pal[ch]!; c.fillRect(x * 8, y * 8, 8, 8); }));
    const blob = (await new Promise<Blob | null>((r) => cv.toBlob(r, 'image/png')))!;
    await window.__bs.importFiles([new File([blob], 'frame.png', { type: 'image/png' })]);
  });
  await expect(page.locator('#importer')).toHaveClass(/active/);
  await expect(page.locator('#impStats')).toHaveText(/^7×7 · 49 beads · 3 colors/);
  const box = (await page.locator('#impCanvas').boundingBox())!;
  const tapCenter = () => page.mouse.click(box.x + box.width / 2, box.y + box.height / 2); // the picture is centered

  // Simple mode: Outside removes the border but not the white shut inside the frame, which is striped.
  await page.locator('#impBgOn').check();
  await expect(page.locator('#impStats')).toHaveText(/^5×5 · 25 beads · 3 colors/);
  await expect(page.locator('.imp-simple .imp-bg-info')).toHaveText(/Striped/);
  await tapCenter();
  await expect(page.locator('#impStats')).toHaveText(/^5×5 · 17 beads · 2 colors/);
  await expect(page.locator('.imp-simple .imp-bg-areas')).toBeVisible();
  await expect(page.locator('.imp-simple .imp-bg-info')).not.toHaveText(/Striped/);
  await tapCenter(); // the same area again: back to beads
  await expect(page.locator('#impStats')).toHaveText(/^5×5 · 25 beads · 3 colors/);
  await expect(page.locator('.imp-simple .imp-bg-areas')).toBeHidden();
  await tapCenter();
  await expect(page.locator('#impStats')).toHaveText(/^5×5 · 17 beads/);
  await page.locator('.imp-simple .imp-bg-areas button').click(); // Reset areas
  await expect(page.locator('#impStats')).toHaveText(/^5×5 · 25 beads/);
  // Undo steps back through the picks: Reset areas, then the last tap
  await expect(page.locator('#impUndo')).toBeVisible();
  await page.click('#impUndo');
  await expect(page.locator('#impStats')).toHaveText(/^5×5 · 17 beads/);
  await page.click('#impUndo');
  await expect(page.locator('#impStats')).toHaveText(/^5×5 · 25 beads/);

  // Everywhere removes the inside white too; a tap keeps it.
  await page.click('#impMore');
  await page.click('#impTabs button[data-t=bg]');
  await page.click('#impBgMode button[data-m=all]');
  await expect(page.locator('#impStats')).toHaveText(/^5×5 · 17 beads/);
  await tapCenter();
  await expect(page.locator('#impStats')).toHaveText(/^5×5 · 25 beads/);
  await expect(page.locator('.imp-adv .imp-bg-areas')).toContainText('1 area picked by hand');
  await page.click('#impAdd');
  await expect(page.locator('#menu')).toHaveClass(/active/);
  expect(await page.evaluate(() => window.__bs.metas[0]!.colors)).toBe(3);
});

test('import editor: bulk import shows every picture with shared settings', async ({ page }) => {
  await page.evaluate(async () => {
    // Three pictures on a white background and one without a plain background (warned about once removal is on)
    const files = [];
    for (const [i, color] of ['#3366ff', '#ff3366', '#33cc66', 'busy'].entries()) {
      const cv = document.createElement('canvas');
      cv.width = 8; cv.height = 8;
      const ctx = cv.getContext('2d')!;
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 8, 8);
      if (color === 'busy') {
        for (let k = 0; k < 64; k++) { ctx.fillStyle = ['#e33', '#3e3', '#33e', '#ee3'][(k * 7) % 4]!; ctx.fillRect(k % 8, k >> 3, 1, 1); }
      } else { ctx.fillStyle = color; ctx.fillRect(2, 2, 4, 3); ctx.fillStyle = '#222'; ctx.fillRect(3, 3, 1, 1); }
      files.push(new File([(await new Promise<Blob | null>((r) => cv.toBlob(r, 'image/png')))!], `pic${i + 1}.png`, { type: 'image/png' }));
    }
    await window.__bs.importFiles(files);
  });
  await expect(page.locator('#importer')).toHaveClass(/bulk/);
  await expect(page.locator('.imp-tile')).toHaveCount(4);
  await expect(page.locator('#impTitle')).toHaveText('4 pictures');
  await expect(page.locator('#impAdd')).toHaveText('Add 4');
  await expect(page.locator('#impFolderName')).toHaveText(/^Imported /);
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
  await expect(page.locator('#folderName')).toHaveText(/^Imported /); // several pictures: a new folder
  await expect(page.locator('#levels .card')).toHaveCount(3);
  const names = await page.evaluate(() => window.__bs.metas.slice(0, 3).map((m) => `${m.name} ${m.w}x${m.h} ${m.colors}`));
  expect(names).toEqual(['pic3 4x3 2', 'Second 4x3 2', 'pic1 4x3 2']);
});

test('import editor: a large bulk import keeps its tiles full size', async ({ page }) => {
  await page.evaluate(async () => {
    const files = [];
    for (let i = 0; i < 40; i++) {
      const cv = document.createElement('canvas');
      cv.width = 6; cv.height = 6;
      const ctx = cv.getContext('2d')!;
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 6, 6); ctx.fillStyle = `hsl(${i * 9},70%,50%)`; ctx.fillRect(1, 1, 4, 4);
      files.push(new File([(await new Promise<Blob | null>((r) => cv.toBlob(r, 'image/png')))!], `p${i}.png`, { type: 'image/png' }));
    }
    await window.__bs.importFiles(files);
  });
  await expect(page.locator('.imp-tile')).toHaveCount(40);
  await expect(page.locator('#impAdd')).toHaveText('Add 40');
  const tile = page.locator('.imp-tile').last();
  await tile.scrollIntoViewIfNeeded();
  const box = (await tile.boundingBox())!;
  expect(box.height).toBeGreaterThan(box.width); // square picture plus its caption, not squashed
});

test('import editor: cancel adds nothing', async ({ page }) => {
  await page.evaluate(async () => {
    const cv = document.createElement('canvas');
    cv.width = 6; cv.height = 6;
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = '#3366ff'; ctx.fillRect(0, 0, 6, 6); ctx.fillStyle = '#ffcc00'; ctx.fillRect(2, 2, 2, 2);
    const blob = (await new Promise<Blob | null>((r) => cv.toBlob(r, 'image/png')))!;
    await window.__bs.importFiles([new File([blob], 'tiny.png', { type: 'image/png' })]);
  });
  await expect(page.locator('#importer')).toHaveClass(/active/);
  await page.click('#impCancel');
  await expect(page.locator('#menu')).toHaveClass(/active/);
  await expect(page.locator('#levels .fcard')).toHaveCount(1);
  expect(await page.evaluate(() => window.__bs.metas.length)).toBe(SAMPLES.length);
});

test('import editor: pick the frame of an animated GIF', async ({ page }) => {
  // 32×32 GIF, three frames of 8×8 art enlarged 4×: frame k uses k + 2 colors.
  const pal = [[230, 57, 70], [29, 53, 87], [69, 123, 157], [241, 250, 238]];
  const frames = [0, 1, 2].map((k) => {
    const idx = [];
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
      const X = x >> 2, Y = y >> 2;
      idx.push((X * 3 + Y * 5 + X * Y) % (k + 2));
    }
    return { idx };
  });
  const bytes = [...gif(32, 32, pal, frames)];
  await page.evaluate(async (bytes) => {
    const file = new File([new Uint8Array(bytes)], 'walk.gif', { type: 'image/gif' });
    await window.__bs.importFiles([file]);
  }, bytes);
  await expect(page.locator('#importer')).toHaveClass(/active/);
  await expect(page.locator('#impStats')).toHaveText(/^8×8 · 64 beads · 2 colors/);
  await page.click('#impMore');
  // The Frame tab shows (and opens, with the original picture) for animated pictures only
  await expect(page.locator('#impFrameTab')).toBeVisible();
  await expect(page.locator('#impFrameTab')).toHaveClass(/on/);
  await expect(page.locator('#impView button[data-v=source]')).toHaveClass(/on/);
  const tiles = page.locator('#impFrames .imp-frame');
  await expect(tiles).toHaveCount(3);
  await expect(tiles.nth(0)).toHaveClass(/on/);
  await tiles.nth(2).click();
  await expect(tiles.nth(2)).toHaveClass(/on/);
  await expect(page.locator('#impStats')).toHaveText(/^8×8 · 64 beads · 4 colors/);
  await tiles.nth(1).click();
  await expect(page.locator('#impFrameInfo')).toHaveText(/frame 2\./);
  await expect(page.locator('#impStats')).toHaveText(/· 3 colors/);
  // Tabs pick their view: Background and Colors show pixel art, Grid and Frame the original
  await page.click('#impTabs button[data-t=colors]');
  await expect(page.locator('#impView button[data-v=pixels]')).toHaveClass(/on/);
  await page.click('#impTabs button[data-t=grid]');
  await expect(page.locator('#impView button[data-v=source]')).toHaveClass(/on/);
  await page.click('#impAdd');
  await expect(page.locator('#menu')).toHaveClass(/active/);
  expect(await page.evaluate(() => { const m = window.__bs.metas[0]!; return `${m.name} ${m.colors}`; })).toBe('walk 3');

  // A still picture has no Frame tab
  await page.evaluate(async () => {
    const cv = document.createElement('canvas');
    cv.width = 4; cv.height = 4;
    cv.getContext('2d')!.fillRect(0, 0, 2, 2);
    const blob = (await new Promise<Blob | null>((r) => cv.toBlob(r, 'image/png')))!;
    await window.__bs.importFiles([new File([blob], 'still.png', { type: 'image/png' })]);
  });
  await expect(page.locator('#importer')).toHaveClass(/active/);
  await expect(page.locator('#impStats')).toHaveText(/beads/);
  await expect(page.locator('#impFrameTab')).toBeHidden();
  await expect(page.locator('#impTabs button[data-t=grid]')).toHaveClass(/on/);
});

test('import editor: merge look-alikes joins colors players would mix up', async ({ page }) => {
  await page.evaluate(async () => {
    const cv = document.createElement('canvas');
    cv.width = 6; cv.height = 6;
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = '#2e7d32'; ctx.fillRect(0, 0, 3, 6); ctx.fillStyle = '#34843a'; ctx.fillRect(3, 0, 3, 6);
    ctx.fillStyle = '#e53935'; ctx.fillRect(0, 2, 6, 2);
    const blob = (await new Promise<Blob | null>((r) => cv.toBlob(r, 'image/png')))!;
    await window.__bs.importFiles([new File([blob], 'greens.png', { type: 'image/png' })]);
  });
  await expect(page.locator('#importer')).toHaveClass(/active/);
  await expect(page.locator('#impPal')).toHaveAttribute('data-count', '3');
  await expect(page.locator('.imp-simple .imp-alike-v')).toHaveText('Off');
  await expect(page.locator('#impOutlines')).toBeChecked();
  await expect(page.locator('#impPick button[data-p=vivid]')).toHaveClass(/on/);
  const steps = page.locator('.imp-simple .imp-row', { has: page.locator('.imp-alike') }).locator('.slide-step button');
  await steps.last().click(); // + : one step up
  await expect(page.locator('.imp-simple .imp-alike-v')).toHaveText('0.05');
  await steps.first().click(); // − : back to off
  await expect(page.locator('.imp-simple .imp-alike-v')).toHaveText('Off');
  await page.locator('.imp-simple .imp-alike').fill('1.5');
  await expect(page.locator('.imp-simple .imp-alike-v')).toHaveText('1.50');
  await expect(page.locator('#impPal')).toHaveAttribute('data-count', '2'); // the two greens become one
  await page.click('#impCancel');
});

/** Make PNG files in the page: each picture is rows of color letters. */
async function pictures(page: Page, list: { name: string; rows: string[] }[]) {
  return page.evaluateHandle(async (list) => {
    const pal: Record<string, string> = { r: '#e53935', b: '#1e88e5', y: '#fdd835', g: '#43a047' };
    const files: File[] = [];
    for (const { name, rows } of list) {
      const cv = document.createElement('canvas');
      cv.width = rows[0]!.length; cv.height = rows.length;
      const ctx = cv.getContext('2d')!;
      rows.forEach((row, y) => [...row].forEach((ch, x) => { ctx.fillStyle = pal[ch]!; ctx.fillRect(x, y, 1, 1); }));
      files.push(new File([(await new Promise<Blob | null>((r) => cv.toBlob(r, 'image/png')))!], name + '.png', { type: 'image/png' }));
    }
    return files;
  }, list);
}

/** Win the open (tiny) board by tapping beads, holes and the tray like a player. */
async function solve(page: Page) {
  await page.waitForFunction(() => window.__bs.P.game && document.getElementById('play')!.classList.contains('active'));
  for (let step = 0; step < 60; step++) {
    const tap = await page.evaluate(() => {
      const { P } = window.__bs, g = P.game, v = P.view, t = P.tray;
      const cell = (i: number) => ({ x: v.tx + ((i % g.w) + 0.5) * v.scale, y: v.ty + (Math.floor(i / g.w) + 0.5) * v.scale });
      if (g.won) return null;
      const empty = [];
      for (let i = 0; i < g.beads.length; i++) if (g.target[i] && !g.beads[i]) empty.push(i);
      if (g.trayCount) {
        const c = g.tray.findIndex((k, c) => c > 0 && k > 0), hole = empty.find((i) => g.target[i] === c);
        if (hole !== undefined) return [{ x: t.ox + t.s / 2, y: t.oy + t.s / 2 }, cell(hole)];
      }
      for (const h of empty) {
        for (let b = 0; b < g.beads.length; b++) {
          if (g.beads[b] === g.target[h] && g.beads[b] !== g.target[b] && !g.isLocked(b as CellIndex)) return [cell(b), cell(h)];
        }
      }
      for (let b = 0; b < g.beads.length; b++) {
        if (g.beads[b] && g.beads[b] !== g.target[b] && !g.isLocked(b as CellIndex)) return [cell(b), { x: 200, y: t.y + t.h / 2 }];
      }
      return [];
    });
    if (!tap) return;
    for (const p of tap) await page.mouse.click(p.x, p.y);
    await page.waitForTimeout(50);
  }
  throw new Error('could not solve the board');
}

test('folders: bulk import into a new folder, win, next board, play random', async ({ page }) => {
  const files = await pictures(page, [{ name: 'Beta', rows: ['rb', 'br'] }, { name: 'Alpha', rows: ['yg', 'gy'] }]);
  await page.evaluate((files) => window.__bs.importFiles(files), files);
  await expect(page.locator('#importer')).toHaveClass(/bulk/);
  await expect(page.locator('#impFolderName')).toHaveText(/^Imported /);

  // Choose the folder: the picker takes a new name. The protected starter folder is neither listed nor allowed.
  await page.click('#impFolder');
  await expect(page.locator('#folderPick')).toHaveClass(/show/);
  await expect(page.locator('#folderPickList .folder-opt')).toHaveCount(0);
  await page.fill('#folderPickName', 'built-in');
  await page.click('#folderPickNew');
  await expect(page.locator('#folderPick')).toHaveClass(/show/);
  await page.fill('#folderPickName', 'Tiny');
  await page.click('#folderPickNew');
  await expect(page.locator('#impFolderName')).toHaveText('Tiny');
  await page.click('#impAdd');
  await expect(page.locator('#folderName')).toHaveText('Tiny');
  await expect(page.locator('#levels .card .name')).toHaveText(['Alpha', 'Beta']);

  // Win Alpha: Next board goes to Beta, the only unfinished one.
  await page.locator('#levels .card', { hasText: 'Alpha' }).click();
  await solve(page);
  await expect(page.locator('#winPanel')).toHaveClass(/show/, { timeout: 8000 });
  await expect(page.locator('#winNext')).toBeVisible();
  await page.click('#winNext');
  await expect(page.locator('#levelName')).toHaveText('Beta');
  await expect(page.locator('#winPanel')).not.toHaveClass(/show/);

  // Win Beta too: nothing unfinished is left, so no Next board.
  await solve(page);
  await expect(page.locator('#winPanel')).toHaveClass(/show/, { timeout: 8000 });
  await expect(page.locator('#winNext')).toBeHidden();
  await page.click('#winBack');
  await expect(page.locator('#folderName')).toHaveText('Tiny');
  await expect(page.locator('#folderCount')).toHaveText('2 pictures · 2 done');

  // All folders: the newest first; Play random opens an unfinished starter picture.
  await page.click('#folderBack');
  await expect(page.locator('#levels .fcard .name')).toHaveText(['Tiny', STARTERS]);
  await expect(page.locator('#levels .fcard').first().locator('.meta')).toHaveText('2 pictures · 2 done');
  const starters = page.locator('#levels .fcard', { hasText: STARTERS });
  await starters.locator('.more').click();
  await expect(starters.locator('.menu button')).toHaveText(['Play random']); // protected, nothing started
  await starters.locator('[data-a=play]').click();
  await expect(page.locator('#play')).toHaveClass(/active/);
  expect(SAMPLES).toContain(await page.locator('#levelName').textContent());
  await page.click('#backBtn');
  await expect(page.locator('#folderName')).toHaveText(STARTERS);
  await page.click('#folderPlay');
  await expect(page.locator('#play')).toHaveClass(/active/);
});

test('balancing test: a board from the test folder with a locked tray, move log, feedback, export', async ({ page }) => {
  const files = await pictures(page, [{ name: 'Beta', rows: ['rb', 'br'] }, { name: 'Alpha', rows: ['yg', 'gy'] }]);
  await page.evaluate((files) => window.__bs.importFiles(files), files);
  await page.click('#impFolder');
  await page.fill('#folderPickName', 'Balancing Test Boards');
  await page.click('#folderPickNew');
  await page.click('#impAdd');
  await expect(page.locator('#folderName')).toHaveText('Balancing Test Boards');

  const devMenu = async () => {
    await page.click('#settingsBtn');
    if (!await page.locator('#devRow').isVisible()) for (let k = 0; k < 5; k++) await page.click('#versionInfo');
    await page.click('#devBtn');
  };
  await devMenu();
  await page.click('#devBalanceNew');
  await expect(page.locator('#play')).toHaveClass(/active/);
  await expect(page.locator('#levelName')).toHaveText(/^Test 1: (Alpha|Beta)$/);
  const first = await page.evaluate(() => {
    const { P } = window.__bs;
    return { folder: P.meta.folder, lock: P.meta.balance, capacity: P.game.capacity, step: P.game.step };
  });
  expect(first.folder).toBe('Balancing Test Games');
  // 4 beads in 2 colors of 2: X = 2 + 3√4 = 8, so start = max(4, 8/12) = 4 and step = 3·8/(4·2) = 3 at the centre.
  expect(first.lock).toMatchObject({ start: 4, step: 3 });
  expect(first).toMatchObject({ capacity: 4, step: 3 });
  await page.click('#playMore');
  await expect(page.locator('#playMenu [data-a=feedback]')).toBeVisible();
  await expect(page.locator('#playMenu [data-a=reshuffle]')).toBeHidden(); // a test game keeps its seed
  await page.click('#playMore');

  // Winning asks for feedback once; it is kept with the game's log.
  await solve(page);
  await expect(page.locator('#balanceFeedback')).toHaveClass(/show/, { timeout: 8000 });
  await page.locator('#balanceScore button', { hasText: /^8$/ }).click();
  await page.locator('#balanceFeel button', { hasText: 'About right' }).click();
  await page.fill('#balanceText', 'Quick one');
  await page.click('#balanceSave');
  await expect(page.locator('#balanceFeedback')).not.toHaveClass(/show/);
  await expect(page.locator('#winFeedback')).toBeVisible();
  await page.click('#winBack');
  await expect(page.locator('#folderName')).toHaveText('Balancing Test Games');
  const rec = await page.evaluate(async () => {
    const m = window.__bs.metas.find((m) => m.balance)!;
    return (await window.__bs.store.getJSON('B_' + m.id)) as { k: number; feedback: unknown; events: { e: string }[] };
  });
  expect(rec.k).toBe(0);
  expect(rec.feedback).toMatchObject({ score: 8, tray: 'right', text: 'Quick one' });
  const kinds = rec.events.map((e) => e.e);
  expect(kinds[0]).toBe('open');
  expect(kinds).toContain('move');
  expect(kinds.slice(-2)).toEqual(['win', 'leave']);

  // The second test plays the other board.
  await devMenu();
  await page.click('#devBalanceNew');
  await expect(page.locator('#levelName')).toHaveText(/^Test 2: /);
  await page.click('#backBtn');

  // Export: every test game as JSON with its board, values, log and feedback.
  await devMenu();
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#devBalanceExport')]);
  const data = JSON.parse(await (await import('node:fs/promises')).readFile((await download.path())!, 'utf8'));
  expect(data.format).toBe('bead-sorter-balancing');
  expect(data.games).toHaveLength(2);
  const names = data.games.map((g: { source: { name: string } }) => g.source.name).sort();
  expect(names).toEqual(['Alpha', 'Beta']);
  const won = data.games.find((g: { k: number }) => g.k === 0);
  expect(won).toMatchObject({ values: { start: 4, step: 3 }, outcome: { won: true }, feedback: { score: 8 },
    board: { w: 2, h: 2, N: 4 } });
});

test('folders: started boards sort first; protected starters; move, rename and pick a folder', async ({ page }) => {
  // A move on Sunset puts it ahead of the untouched pictures.
  await openBoard(page, 'Sunset');
  const bead = await page.evaluate(() => {
    const g = window.__bs.P.game;
    for (let i = 0; i < g.beads.length; i++) if (g.beads[i] && !g.isLocked(i as CellIndex)) return i;
    return -1;
  });
  const p = await cellPoint(page, bead);
  await page.mouse.click(p.x, p.y);
  await page.mouse.click(200, await page.evaluate(() => window.__bs.P.tray.y + window.__bs.P.tray.h / 2));
  await page.click('#backBtn');
  await expect(page.locator('#levels .card .name')).toHaveText(['Sunset', 'Cactus', 'Little heart', 'Ringed planet']);

  // The Built-in folder is protected: no rename or delete, and its pictures can only be started over.
  await page.click('#folderMore');
  await expect(page.locator('#folderMenu button')).toHaveText(['Reset progress']);
  const sunset = page.locator('#levels .card', { hasText: 'Sunset' });
  await sunset.locator('.more').click();
  await expect(sunset.locator('.menu button')).toHaveText(['Reset progress']);
  // Untouched ones have nothing to reset, so no menu at all.
  await expect(page.locator('#levels .card', { hasText: 'Cactus' }).locator('.more')).toHaveCount(0);
  await page.click('#folderBack');

  // Single imports go to Uploads; move one to a new folder.
  const leaf = await pictures(page, [{ name: 'Fern', rows: ['gy', 'yg'] }]);
  await page.evaluate((files) => window.__bs.importFiles(files), leaf);
  await page.click('#impAdd');
  await expect(page.locator('#folderName')).toHaveText('Uploads');
  const fern = page.locator('#levels .card', { hasText: 'Fern' });
  await fern.locator('.more').click();
  await fern.locator('[data-a=move]').click();
  await page.fill('#folderPickName', 'Favorites');
  await page.click('#folderPickNew');
  await expect(page.locator('#menu')).not.toHaveClass(/in-folder/); // Uploads is empty now

  // Rename it.
  await openFolder(page, 'Favorites');
  page.once('dialog', (d) => d.accept('Plants'));
  await page.click('#folderMore');
  await page.click('#folderMenu [data-a=rename]');
  await expect(page.locator('#folderName')).toHaveText('Plants');

  // A single import can go to that folder instead of Uploads.
  const files = await pictures(page, [{ name: 'Leaf', rows: ['gg', 'gy'] }]);
  await page.evaluate((files) => window.__bs.importFiles(files), files);
  await expect(page.locator('#impFolderName')).toHaveText('Uploads');
  await page.click('#impFolder');
  await page.locator('#folderPickList .folder-opt', { hasText: 'Plants' }).click();
  await expect(page.locator('#impFolderName')).toHaveText('Plants');
  await page.click('#impAdd');
  await expect(page.locator('#folderName')).toHaveText('Plants');
  await expect(page.locator('#levels .card .name')).toHaveText(['Fern', 'Leaf']);

  // Delete the folder with everything in it (two pictures: the full popup).
  await page.click('#folderMore');
  await page.click('#folderMenu [data-a=delete]');
  await page.click('#confirmOk');
  await expect(page.locator('#menu')).not.toHaveClass(/in-folder/);
  await expect(page.locator('#levels .fcard .name')).toHaveText([STARTERS]);
  expect(await page.evaluate(() => window.__bs.metas.length)).toBe(SAMPLES.length);
});

test('folders: saves from before built-in starters keep their pictures and progress', async ({ page }) => {
  // Play a move on Cactus, then rewrite the save the way older versions stored it: starters as imports with random
  // ids and no folder.
  await openBoard(page, 'Cactus');
  const bead = await page.evaluate(() => {
    const g = window.__bs.P.game;
    for (let i = 0; i < g.beads.length; i++) if (g.beads[i] && !g.isLocked(i as CellIndex)) return i;
    return -1;
  });
  const p = await cellPoint(page, bead);
  await page.mouse.click(p.x, p.y);
  await page.mouse.click(200, await page.evaluate(() => window.__bs.P.tray.y + window.__bs.P.tray.h / 2));
  await page.click('#backBtn');
  await savedStarted(page, 'Cactus');
  await page.evaluate(async () => {
    const { store, metas } = window.__bs;
    const old = metas.map(({ folder, started, builtin, ...m }) => ({ ...m, id: 'old-' + m.id, created: 1 }));
    old.push({ ...old[0]!, id: 'mine', name: 'My own art', created: 9, progress: 0 });
    await store.putBytes('S_old-starter-cactus', (await store.getBytes('S_starter-cactus'))!);
    await store.del('S_starter-cactus');
    await store.putJSON('meta', old);
  });
  await page.reload();
  await page.waitForFunction(() => window.__bs && document.querySelectorAll('#levels .fcard').length > 0);
  await expect(page.locator('#levels .fcard .name')).toHaveText(['Uploads', STARTERS]); // the own picture is newest
  await openFolder(page, STARTERS);
  await expect(page.locator('#levels .card .name')).toHaveText(['Cactus', 'Little heart', 'Ringed planet', 'Sunset']);
  expect(await page.evaluate(() => window.__bs.metas.filter((m) => m.id.startsWith('old-')).length)).toBe(0);
  await openBoard(page, 'Cactus');
  expect(await page.evaluate(() => window.__bs.P.game.moves)).toBe(1); // the game carried over
});

test('starter pictures come from the code: a broken save cannot replace them', async ({ page }) => {
  const sunset = await page.evaluate(() => { const m = window.__bs.metas.find((m) => m.name === 'Sunset')!; return [m.w, m.h]; });
  await page.evaluate(async () => {
    const { store } = window.__bs;
    await store.putJSON('meta', [{ id: 'starter-sunset', name: 'Hacked', folder: 'Elsewhere', w: 1, h: 1, cells: 1, thumb: '' }]);
    await store.putBytes('L_starter-sunset', new Uint8Array([1, 2, 3, 4]));
    await store.putBytes('S_starter-sunset', new Uint8Array([9, 9, 9]));
    await store.putBytes('S_starter-cactus', new Uint8Array(64)); // unreadable game state
  });
  await page.reload();
  await page.waitForFunction(() => window.__bs && document.querySelectorAll('#levels .fcard').length > 0);
  await expect(page.locator('#levels .fcard .name')).toHaveText([STARTERS]);
  await openFolder(page, STARTERS);
  await expect(page.locator('#levels .card .name')).toHaveText(SAMPLES);
  await openBoard(page, 'Sunset');
  expect(await page.evaluate(() => [window.__bs.P.game.w, window.__bs.P.game.h])).toEqual(sunset);
  await page.click('#backBtn');
  await openBoard(page, 'Cactus');
  expect(await page.evaluate(() => window.__bs.P.game.moves)).toBe(0); // a fresh board instead of the broken one
});

test('folders: the folder menu plays, renames, resets progress and deletes', async ({ page }) => {
  const files = await pictures(page, [{ name: 'Alpha', rows: ['rb', 'br'] }, { name: 'Beta', rows: ['yg', 'gy'] }]);
  await page.evaluate((files) => window.__bs.importFiles(files), files);
  await page.click('#impAdd');
  await expect(page.locator('#folderName')).toHaveText(/^Imported /);
  await page.click('#folderBack');
  const card = () => page.locator('#levels .fcard').first();
  const menu = async () => { await card().locator('.more').click(); return card().locator('.menu'); };

  // Rename
  page.once('dialog', (d) => d.accept('Pets'));
  await (await menu()).locator('[data-a=rename]').click();
  await expect(card().locator('.name')).toHaveText('Pets');
  await expect((await menu()).locator('button')).toHaveText(['Play random', 'Rename', 'Delete']); // nothing to reset yet

  // Play random, then a move so there is progress.
  await card().locator('[data-a=play]').click();
  await expect(page.locator('#play')).toHaveClass(/active/);
  const bead = await page.evaluate(() => { const g = window.__bs.P.game; return g.beads.findIndex((b, i) => !!b && !g.isLocked(i as CellIndex)); });
  const p = await cellPoint(page, bead);
  await page.mouse.click(p.x, p.y);
  await page.mouse.click(200, await page.evaluate(() => window.__bs.P.tray.y + window.__bs.P.tray.h / 2));
  await page.click('#backBtn');
  await page.click('#folderBack');
  const started = () => page.evaluate(() => window.__bs.metas.filter((m) => m.folder === 'Pets' && m.started).length);
  await expect.poll(started).toBe(1);

  // Reset progress and Delete change several saves: they ask in the full popup, and Undo brings everything back.
  await (await menu()).locator('[data-a=reset]').click();
  await expect(page.locator('#confirm')).toHaveClass(/show/);
  await expect(page.locator('#confirmTitle')).toHaveText('Reset progress?');
  await page.click('#confirmOk');
  await expect.poll(started).toBe(0);
  await page.click('#undoLast');
  await expect.poll(started).toBe(1);
  await (await menu()).locator('[data-a=delete]').click();
  await expect(page.locator('#confirmOk')).toHaveText('Delete');
  await page.click('#confirmOk');
  await expect(page.locator('#levels .fcard .name')).toHaveText([STARTERS]);
  await expect(page.locator('#undoText')).toHaveText('Deleted “Pets”');
  await page.click('#undoLast');
  await expect(page.locator('#levels .fcard .name')).toHaveText(['Pets', STARTERS]);
  await expect.poll(started).toBe(1);

  // One picture: Delete asks in a popover next to the card.
  await openFolder(page, 'Pets');
  const alpha = page.locator('#levels .card', { hasText: 'Alpha' });
  await alpha.locator('.more').click();
  await alpha.locator('[data-a=delete]').click();
  await expect(page.locator('#popover')).toHaveClass(/show/);
  await expect(page.locator('#popoverText')).toHaveText('Delete “Alpha” and its progress?');
  await page.click('#popoverOk');
  await expect(page.locator('#levels .card .name')).toHaveText(['Beta']);
  await page.click('#undoLast');
  await expect(page.locator('#levels .card .name')).toHaveCount(2);
  // The level came back too: it opens.
  await page.locator('#levels .card', { hasText: 'Alpha' }).click();
  await expect(page.locator('#levelName')).toHaveText('Alpha');
});

test('folders: sort pictures by name, colors, beads or completion, reversed; the choice survives a reload', async ({ page }) => {
  await openFolder(page, STARTERS);
  await expect(page.locator('#sortBtn')).not.toHaveClass(/\bon\b/);
  const sortBy = async (label: string) => {
    await page.click('#sortBtn');
    await expect(page.locator('#sortMenu')).toHaveClass(/open/);
    await expect(page.locator('#sortMenu button[data-sort]')).toHaveText(['Default', 'Name', 'Colors', 'Beads', 'Completion']);
    await page.locator('#sortMenu button', { hasText: label }).click();
    await expect(page.locator('#sortMenu')).not.toHaveClass(/open/);
  };
  const expected = (key: 'cells' | 'colors' | 'progress') => page.evaluate((key) => window.__bs.metas.filter((m) => m.folder === 'Built-in')
    .sort((a, b) => a[key] - b[key] || a.name.localeCompare(b.name)).map((m) => m.name), key);

  await sortBy('Beads');
  await expect(page.locator('#levels .card .name')).toHaveText(await expected('cells'));
  await expect(page.locator('#sortBtn')).toHaveClass(/\bon\b/);
  await sortBy('Reverse order');
  await expect(page.locator('#levels .card .name')).toHaveText((await expected('cells')).reverse());
  await expect(page.locator('#sortBtn')).toHaveClass(/\brev\b/);
  await sortBy('Reverse order');
  await expect(page.locator('#sortBtn')).not.toHaveClass(/\brev\b/);
  await sortBy('Colors');
  await expect(page.locator('#levels .card .name')).toHaveText(await expected('colors'));

  await page.reload();
  await page.waitForFunction(() => window.__bs && document.querySelectorAll('#levels .fcard').length > 0);
  await openFolder(page, STARTERS);
  await expect(page.locator('#levels .card .name')).toHaveText(await expected('colors'));
  await page.click('#sortBtn');
  await expect(page.locator('#sortMenu button.on')).toHaveText('Colors');
  await page.click('#sortBtn'); // closes it again

  // Name ignores progress; Default puts a started board first.
  await page.evaluate(() => { const m = window.__bs.metas.find((x) => x.name === 'Sunset')!; m.started = true; m.progress = 0.3; });
  await sortBy('Name');
  await expect(page.locator('#levels .card .name')).toHaveText(SAMPLES);
  await sortBy('Reverse order');
  await expect(page.locator('#levels .card .name')).toHaveText([...SAMPLES].reverse());
  await sortBy('Completion'); // keeps the reverse: most complete first
  await expect(page.locator('#levels .card .name')).toHaveText(['Sunset', 'Cactus', 'Little heart', 'Ringed planet']);
  await sortBy('Default');
  await expect(page.locator('#levels .card .name')).toHaveText(['Sunset', 'Cactus', 'Little heart', 'Ringed planet']);
  await expect(page.locator('#sortBtn')).not.toHaveClass(/\b(on|rev)\b/);
  await page.click('#sortBtn');
  await expect(page.locator('#sortMenu button[data-reverse]')).toHaveCount(0); // Default can't be reversed
  await page.click('#sortBtn');
});

test('long press opens a card\'s menu; only the board blocks the system long-press', async ({ page }) => {
  // Long press reaches the page as a contextmenu event (a right-click on desktop). Did the page cancel it?
  const press = (loc: Locator) => loc.evaluate((el) => !el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })));
  const fcard = page.locator('#levels .fcard').first();
  expect(await press(fcard.locator('.fthumbs'))).toBe(true);
  await expect(fcard.locator('.menu')).toHaveClass(/open/);
  await expect(fcard.locator('.menu button').first()).toHaveText('Play random');
  expect(await press(fcard.locator('.fthumbs'))).toBe(true); // a second long press keeps it open
  await expect(fcard.locator('.menu')).toHaveClass(/open/);
  await page.mouse.click(5, 300);
  await expect(fcard.locator('.menu')).not.toHaveClass(/open/);
  await fcard.click({ button: 'right' });
  await expect(fcard.locator('.menu')).toHaveClass(/open/);
  await page.mouse.click(5, 300);

  // A picture card with a menu opens it; an untouched starter (no menu) leaves the long-press alone.
  const files = await pictures(page, [{ name: 'Gamma', rows: ['rb', 'br'] }]);
  await page.evaluate((files) => window.__bs.importFiles(files), files);
  await page.click('#impAdd');
  const card = page.locator('#levels .card', { hasText: 'Gamma' });
  expect(await press(card.locator('.thumb'))).toBe(true);
  await expect(card.locator('.menu')).toHaveClass(/open/);
  await expect(card.locator('.menu button')).toHaveText(['Rename', 'Move to folder…', 'Delete']);
  await expect(page.locator('#play')).not.toHaveClass(/active/);
  await page.mouse.click(5, 300);
  await openFolder(page, STARTERS);
  expect(await press(page.locator('#levels .card').first())).toBe(false);

  // The paste box keeps the system long-press (its Paste menu).
  await page.click('#addBtn');
  expect(await press(page.locator('#pasteBox'))).toBe(false);
  await page.mouse.click(5, 300);

  // The board blocks it.
  await openBoard(page, SAMPLES[0]!);
  expect(await press(page.locator('#gl'))).toBe(true);
});
