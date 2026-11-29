import { milestoneForXp, MILESTONES, streakMultiplier, THRESHOLDS } from '../progression';

describe('journey progression', () => {
  it('uses increasing cumulative thresholds with exact promotion boundaries', () => {
    expect(THRESHOLDS.slice(0, 5)).toEqual([0, 100, 250, 475, 813]);
    for (let level = 1; level < MILESTONES.length; level++) {
      expect(milestoneForXp(THRESHOLDS[level] - 1)).toBe(level - 1);
      expect(milestoneForXp(THRESHOLDS[level])).toBe(level);
    }
    expect(milestoneForXp(999999999)).toBe(9);
  });
  it('grows exponentially and caps the streak bonus', () => {
    expect(streakMultiplier(1)).toBe(1);
    expect(streakMultiplier(2)).toBeCloseTo(1.1);
    expect(streakMultiplier(3)).toBeCloseTo(1.21);
    expect(streakMultiplier(50)).toBe(3);
  });
});
