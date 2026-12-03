// Which confirmation a destructive action gets (ui/confirm.js shows them): 1 inline, 2 popover, 3 popup.

/**
 * `count`: how many saves (pictures, or whole save sets) the action changes. `light`: it only touches PR save data or
 * Debug boards, which never need more than the inline confirm.
 */
export function confirmTier({ count = 1, light = false } = {}) {
  if (light) return 1;
  return count > 1 ? 3 : 2;
}
