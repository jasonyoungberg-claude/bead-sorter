import { describe, it, expect } from 'vitest';
import { confirmTier } from '../../src/core/confirm-tier.js';

describe('confirmation tiers', () => {
  it('asks inline for PR saves and Debug boards, a popover for one save, a popup for several', () => {
    expect(confirmTier({ light: true, count: 50 })).toBe(1);
    expect(confirmTier({ count: 1 })).toBe(2);
    expect(confirmTier()).toBe(2);
    expect(confirmTier({ count: 2 })).toBe(3);
  });

  it('asks inline for everything in a PR build', () => {
    expect(confirmTier({ count: 1, pr: true })).toBe(1);
    expect(confirmTier({ count: 9, pr: true })).toBe(1);
  });
});
