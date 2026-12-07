// Confirmations for destructive actions, in three tiers (pick one with confirmTier):
//   1 inline:  the button turns into a Cancel / confirm pair. PR save data and Debug boards, so it never nags.
//   2 popover: a small box next to the button. Anything that changes one save (one picture).
//   3 popup:   a full confirmation dialog. Anything that changes several saves.
// In a PR build everything is tier 1 (tierFor). Each returns a promise of true (confirmed) or false. Undo afterwards is
// ui/undo.ts.
import { $ } from './dom.ts';
import { confirmTier as tierOf } from '../core/confirm-tier.ts';
import { STORAGE_SUFFIX } from '../platform/build-info.ts';

const ICON_CHECK = '<svg viewBox="0 0 24 24" data-lucide="check"><path d="M20 6 9 17l-5-5"/></svg>';
const ICON_X = '<svg viewBox="0 0 24 24" data-lucide="x"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
const INLINE_MS = 5000; // an inline pair goes back to the button if left alone

type Resolve = (yes: boolean) => void;
/** What confirmTier asks: the popup's title and text (the popover shows only the text), the confirm button's label,
 * and for a popover what it sits next to (an element, or a DOMRect from before it moved). */
export interface Ask { title?: string | undefined; text: string; ok?: string | undefined; anchor?: Element | DOMRect | null | undefined }

let inline: { btn: HTMLElement; pair: HTMLElement; resolve: Resolve; timer: ReturnType<typeof setTimeout>; display: string } | null = null; // {btn, pair, resolve, timer}: the open inline pair
let pop: Resolve | null = null; // resolves the open popover
let answer: Resolve | null = null; // resolves the open popup

export const IN_PR = !!STORAGE_SUFFIX;

/** The tier for an action that changes `count` saves (`light`: PR save data or Debug boards); always 1 in a PR build. */
export const tierFor = ({ count = 1, light = false } = {}) => tierOf({ count, light, pr: IN_PR });

/** Close whatever confirmation is open, as cancelled. */
export function cancelConfirmations() { endInline(false); closePopover(false); closeConfirm(false); }

// ---------- tier 1: inline ----------

function endInline(yes: boolean) {
  if (!inline) return;
  const { btn, pair, resolve, timer, display } = inline;
  inline = null;
  clearTimeout(timer);
  pair.remove();
  btn.style.display = display;
  resolve(yes);
}

/** Tier 1: `btn` becomes a Cancel / `ok` pair in its place (check and x icons for an icon button). */
export function confirmInline(btn: HTMLElement, { ok = 'Confirm' }: { ok?: string | undefined } = {}) {
  cancelConfirmations();
  return new Promise<boolean>((resolve) => {
    const icon = btn.classList.contains('icon');
    const pair = document.createElement('span');
    pair.className = 'inline-confirm' + (icon ? ' icons' : '');
    pair.innerHTML = icon
      ? `<button class="btn icon ic-cancel" title="Cancel">${ICON_X}</button><button class="btn icon danger ic-ok" title="${ok}">${ICON_CHECK}</button>`
      : '<button class="btn ic-cancel">Cancel</button><button class="btn danger ic-ok"></button>';
    if (!icon) pair.querySelector('.ic-ok')!.textContent = ok;
    pair.addEventListener('click', (e) => {
      e.stopPropagation();
      const b = (e.target as Element).closest('button');
      if (b) endInline(b.classList.contains('ic-ok'));
    });
    const display = btn.style.display;
    btn.style.display = 'none';
    btn.after(pair);
    inline = { btn, pair, resolve, display, timer: setTimeout(() => endInline(false), INLINE_MS) };
  });
}

// ---------- tier 2: popover ----------

export const isPopoverOpen = () => !!pop;
export function closePopover(yes = false) {
  if (!pop) return;
  $('popover').classList.remove('show');
  const r = pop;
  pop = null;
  r(yes);
}

/** Tier 2: a small box with `text` and Cancel / `ok`, next to `anchor` (an element, or a DOMRect from before it moved). */
export function confirmPopover(anchor: Element | DOMRect, { text, ok = 'Confirm' }: { text: string; ok?: string | undefined }) {
  cancelConfirmations();
  const el = $('popover');
  $('popoverText').textContent = text;
  $('popoverOk').textContent = ok;
  el.classList.add('show');
  const r = anchor instanceof Element ? anchor.getBoundingClientRect() : anchor;
  const W = innerWidth, H = innerHeight, w = el.offsetWidth, h = el.offsetHeight, gap = 8;
  const left = Math.max(8, Math.min(W - w - 8, r.left + r.width / 2 - w / 2));
  const below = r.bottom + gap + h <= H - 8 || r.top - gap - h < 8;
  el.style.left = left + 'px';
  el.style.top = (below ? r.bottom + gap : r.top - gap - h) + 'px';
  el.classList.toggle('above', !below);
  return new Promise<boolean>((resolve) => { pop = resolve; });
}

// ---------- tier 3: popup ----------

export const isConfirmOpen = () => $('confirm').classList.contains('show');
export function closeConfirm(yes = false) {
  $('confirm').classList.remove('show');
  if (answer) { const r = answer; answer = null; r(yes); }
}

/** Tier 3: the full confirmation popup. */
export function confirmPopup({ title, text, ok = 'Confirm' }: { title?: string | undefined; text: string; ok?: string | undefined }) {
  endInline(false); closePopover(false);
  if (answer) closeConfirm(false);
  $('confirmTitle').textContent = title!; $('confirmText').textContent = text; $('confirmOk').textContent = ok;
  $('confirm').classList.add('show');
  return new Promise<boolean>((res) => { answer = res; });
}

/** Ask in the given tier: `btn` is the button that asked (tier 1 replaces it, tier 2 sits next to `anchor || btn`). */
export function confirmTier(tier: 1 | 2 | 3, btn: HTMLElement, { title, text, ok, anchor }: Ask) {
  if (tier === 1) return confirmInline(btn, { ok });
  if (tier === 2) return confirmPopover(anchor || btn, { text, ok });
  return confirmPopup({ title, text, ok });
}

export function initConfirm() {
  $('confirmCancel').addEventListener('click', () => closeConfirm(false));
  $('confirmOk').addEventListener('click', () => closeConfirm(true));
  $('confirm').addEventListener('click', (e) => { if ((e.target as Element).id === 'confirm') closeConfirm(false); });
  $('popoverCancel').addEventListener('click', (e) => { e.stopPropagation(); closePopover(false); });
  $('popoverOk').addEventListener('click', (e) => { e.stopPropagation(); closePopover(true); });
  $('popover').addEventListener('click', (e) => e.stopPropagation());
  // A tap anywhere else cancels a popover or an inline pair (captured, so the tap that opened one doesn't count).
  document.addEventListener('pointerdown', (e) => {
    if (pop && !$('popover').contains(e.target as Node)) closePopover(false);
    if (inline && !inline.pair.contains(e.target as Node)) endInline(false);
  }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { endInline(false); closePopover(false); } });
}
