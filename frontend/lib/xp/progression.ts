export const MILESTONES = ['Beginning', 'Wanderer', 'Explorer', 'Pathfinder', 'Voyager', 'Trailblazer', 'Navigator', 'Pioneer', 'Wayfinder', 'Horizon'] as const;
export const PROGRESSION_VERSION = 1;
export const THRESHOLDS = MILESTONES.map((_, index) => {
  let total = 0;
  let step = 100;
  for (let i = 0; i < index; i++) {
    total += step;
    step = Math.ceil(step * 1.5);
  }
  return total;
});
export function milestoneForXp(xp: number, thresholds: readonly number[] = THRESHOLDS): number {
  return thresholds.reduce((level, threshold, index) => xp >= threshold ? index : level, 0);
}
export function streakMultiplier(streak: number): number {
  return Math.min(1.1 ** Math.max(0, streak - 1), 3);
}
