import type { SoldierStance, Unit } from './types';

export interface StanceSituation {
  moving: boolean;
  underFire: boolean;
  heavyPressure: boolean;
}

type StanceUnit = Pick<Unit, 'stance' | 'stancePreference' | 'crawling' | 'terrainCrawling' | 'pinned' | 'panicTicks'>;

/**
 * Friendly infantry choose posture from their immediate situation. The resting
 * preference (recruit choice or manual stance order) applies only when they are
 * stationary in a quiet lull. Movement uses an upright posture on normal ground,
 * while fire and heavy suppression pull them down.
 */
export function evaluateStance(unit: StanceUnit, situation: StanceSituation): SoldierStance {
  if (unit.crawling) return 'prone';
  if (unit.terrainCrawling) return unit.stancePreference ?? unit.stance ?? 'standing';
  if (unit.pinned || (unit.panicTicks ?? 0) > 0) return 'prone';
  if (situation.moving) return 'standing';
  if (situation.heavyPressure) return 'prone';
  if (situation.underFire) return 'crouching';
  return unit.stancePreference ?? 'standing';
}
