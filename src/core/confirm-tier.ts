// Which confirmation a destructive action gets (ui/confirm.ts shows them): 1 inline, 2 popover, 3 popup.

/**
 * `count`: how many saves (pictures, or whole save sets) the action changes. `light`: it only touches PR save data or
 * Debug boards, which never need more than the inline confirm. `pr`: running as a PR build, where every save is
 * throwaway test data and resets are frequent, so everything asks inline.
 */
export function confirmTier({ count = 1, light = false, pr = false }: { count?: number; light?: boolean; pr?: boolean } = {}):
  1 | 2 | 3 {

  if (light || pr) return 1;
  return count > 1 ? 3 : 2;
}
