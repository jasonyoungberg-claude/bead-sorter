// Tray balancing tests (developer menu): New test game copies a board from the "Balancing Test Boards" folder into
// "Balancing Test Games" with a tray start and step picked by core/balance.ts and locked (Meta.balance); the
// feedback popup (score, how the tray felt, notes) for the open test game; Export writes every test game as JSON.
import { $, toast } from './dom.ts';
import { metas, addLevel, loadLevel, saveMetas } from './library.ts';
import { closeDev } from './dev.ts';
import { closeSettings } from './settings.ts';
import { store } from '../platform/storage.ts';
import { writeFile } from '../platform/save-files.ts';
import { BUILD, versionLabel, STORAGE_SUFFIX } from '../platform/build-info.ts';
import { folderOf } from '../core/folders.ts';
import { BOARDS_FOLDER, GAMES_FOLDER, TRAY_FEELS, boardStats, pickTest, balanceExport } from '../core/balance.ts';
import type { BalanceRecord, ExportGame, PastTest, TestBoard, TrayFeel } from '../core/balance.ts';
import { LAYOUTS, trayPlan } from '../core/level.ts';
import { TRAY_DEFAULTS } from '../core/tray-tuning.ts';
import { parseGameState } from '../core/parse.ts';
import { Game } from '../core/game.ts';
import { P } from '../play/state.ts';
import { openLevel } from '../play/session.ts';
import { balanceKey, openRecord, readBalance, setFeedback } from '../play/balance-log.ts';
import type { Level, Meta } from '../core/types.ts';

const inFolder = (m: Meta, name: string) => folderOf(m).toLowerCase() === name.toLowerCase();
/** Stats of the boards tested so far, by id (loading a big level takes a moment). */
const statsCache = new Map<string, TestBoard>();

async function testBoards(): Promise<TestBoard[]> {
  const out: TestBoard[] = [];
  for (const m of metas.filter((m) => inFolder(m, BOARDS_FOLDER) && !m.balance)) {
    let b = statsCache.get(m.id);
    if (!b) {
      try { b = { id: m.id, name: m.name, ...boardStats(await loadLevel(m)) }; } catch (e) { console.warn(m.name, e); continue; }
      statsCache.set(m.id, b);
    }
    if (b.N) out.push(b);
  }
  return out;
}

/** Every test game in the library with its record. */
async function testGames() {
  const out: { meta: Meta; rec: BalanceRecord }[] = [];
  for (const meta of metas.filter((m) => m.balance)) {
    const rec = await readBalance(meta.id);
    if (rec) out.push({ meta, rec });
  }
  return out;
}

let starting = false;
/** Pick a board and values, copy the board into the test games folder with its tray locked, and open it. */
async function newTestGame() {
  if (starting) return;
  starting = true;
  try {
    const boards = await testBoards();
    if (!boards.length) { toast(`Add pictures to a folder named “${BOARDS_FOLDER}” first`, 3000); return; }
    const games = await testGames();
    const past: PastTest[] = games.map(({ rec }) => ({ source: rec.source.id, N: rec.stats.N, u: rec.u, v: rec.v }));
    const k = games.reduce((n, { rec }) => Math.max(n, rec.k + 1), 0);
    const pick = pickTest(boards, past, k)!;
    const src = metas.find((m) => m.id === pick.board.id)!;
    const level = await loadLevel(src);
    const seed = (Math.random() * 2 ** 31) | 0;
    const meta = await addLevel(`Test ${k + 1}: ${src.name}`, level, GAMES_FOLDER);
    meta.balance = { start: pick.start, step: pick.step, seed };
    const { board, u, v, a, b, start, step } = pick;
    const rec: BalanceRecord = { k, source: { id: board.id, name: board.name }, created: Date.now(), start, step, a, b, u, v,
      stats: { N: board.N, C: board.C, L: board.L }, seed, layout: LAYOUTS[0], feedback: null, events: [] };
    await store.putJSON(balanceKey(meta.id), rec);
    await saveMetas();
    closeDev(); closeSettings();
    await openLevel(meta);
  } catch (e) {
    toast('Balancing test failed: ' + ((e as Error).message || String(e)), 4000);
  } finally { starting = false; }
}

/** How a test game stands: the open game if it's this one, else its saved state. */
function outcomeOf(meta: Meta, level: Level, saved: Uint8Array | null) {
  let g: Game | null = P.game && P.meta?.id === meta.id ? P.game : null;
  if (!g && saved && meta.balance) {
    const st = parseGameState(saved, level, meta.balance);
    if (st.ok) g = new Game(level, st.value);
  }
  return g && { won: g.won, moves: g.moves, progress: g.correctTotal / g.N, colorsDone: g.doneColors, capacity: g.capacity };
}

async function exportData() {
  const list: ExportGame[] = [];
  for (const { meta, rec } of await testGames()) {
    // The open game's record holds moves not saved yet.
    const live = P.meta?.id === meta.id ? openRecord() : null;
    const level = await loadLevel(meta);
    const plan = trayPlan(rec.stats.N, rec.stats.C, TRAY_DEFAULTS);
    list.push({ id: meta.id, name: meta.name, rec: live ?? rec, level,
      outcome: outcomeOf(meta, level, await store.getBytes('S_' + meta.id)), current: { start: plan.base, step: plan.step } });
  }
  if (!list.length) { toast(`No test games yet: start one with New game`, 2400); return; }
  const data = balanceExport(list, { version: versionLabel(), build: BUILD });
  const name = `bead-sorter${STORAGE_SUFFIX}-balancing-${new Date().toISOString().slice(0, 10)}.json`;
  const where = await writeFile(name, new TextEncoder().encode(JSON.stringify(data)));
  toast(`${list.length} test ${list.length === 1 ? 'game' : 'games'} saved to ${where}`, 3000);
}

// ---------- feedback ----------

let score: number | null = null, feel: TrayFeel | null = null;

function syncFeedback() {
  for (const b of $('balanceScore').querySelectorAll<HTMLButtonElement>('button')) b.classList.toggle('on', Number(b.dataset['v']) === score);
  for (const b of $('balanceFeel').querySelectorAll<HTMLButtonElement>('button')) b.classList.toggle('on', b.dataset['v'] === feel);
}

/** Open the feedback popup for the open test game. `auto` (after a win) only opens it when there's no score yet. */
export function askFeedback(auto: boolean) {
  const rec = openRecord();
  if (!rec || (auto && rec.feedback?.score)) return;
  const f = rec.feedback;
  score = f?.score ?? null; feel = f?.tray ?? null;
  $('balanceText').value = f?.text ?? '';
  const g = P.game;
  $('balanceInfo').textContent = g ? `Test ${rec.k + 1} · ${g.won ? 'finished' : Math.floor(g.correctTotal / g.N * 100) + '% done'} in ` +
    `${g.moves.toLocaleString()} moves` : '';
  syncFeedback();
  $('balanceFeedback').classList.add('show');
}

export const isFeedbackOpen = () => $('balanceFeedback').classList.contains('show');
export const closeFeedback = () => $('balanceFeedback').classList.remove('show');

function saveFeedback() {
  setFeedback({ score, tray: feel, text: $('balanceText').value.trim(), at: Date.now() });
  closeFeedback();
  toast('Feedback saved', 1400);
}

export function initBalance() {
  $('balanceScore').innerHTML = Array.from({ length: 10 }, (_, i) => `<button class="btn" data-v="${i + 1}">${i + 1}</button>`).join('');
  $('balanceFeel').innerHTML = TRAY_FEELS.map((v) =>
    `<button class="btn" data-v="${v}">${{ small: 'Too small', right: 'About right', big: 'Too big' }[v]}</button>`).join('');
  $('balanceScore').addEventListener('click', (e) => {
    const v = Number((e.target as Element).closest<HTMLButtonElement>('button')?.dataset['v']);
    if (v) { score = score === v ? null : v; syncFeedback(); }
  });
  $('balanceFeel').addEventListener('click', (e) => {
    const v = TRAY_FEELS.find((x) => x === (e.target as Element).closest<HTMLButtonElement>('button')?.dataset['v']);
    if (v) { feel = feel === v ? null : v; syncFeedback(); }
  });
  $('balanceSave').addEventListener('click', saveFeedback);
  $('balanceCancel').addEventListener('click', closeFeedback);
  $('balanceFeedback').addEventListener('click', (e) => { if ((e.target as Element).id === 'balanceFeedback') closeFeedback(); });
  $('winFeedback').addEventListener('click', () => askFeedback(false));
  $('devBalanceNew').addEventListener('click', () => { void newTestGame(); });
  $('devBalanceExport').addEventListener('click', () => { exportData().catch((e: Error) => toast('Export failed: ' + e.message, 4000)); });
}
