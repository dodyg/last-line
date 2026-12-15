import { CONFIG } from '../content/config';
import type { FieldOrders } from './tactics';
import type { SimState, Unit } from './types';

const interval = Math.round(CONFIG.tickRate / 3);
const dt = interval / CONFIG.tickRate;
const veteran = (u: Unit) => u.xp >= CONFIG.automaticSupport.unlockXp;
const nearby = (a: Unit, b: Unit) =>
  (a.pos.x - b.pos.x) ** 2 + (a.pos.y - b.pos.y) ** 2 <= CONFIG.morale.cohesionRange ** 2;

export function steady(u: Unit): void {
  u.panicTicks = 0;
  u.composureTicks = 12 * CONFIG.tickRate;
}

// Sample only living player infantry. Snapshot retreat signals before applying
// losses so a single panic cannot cascade through an entire line in one tick.
export function updatePsychology(state: SimState, orders: FieldOrders, infantry: (u: Unit) => boolean): void {
  if (state.ticks % interval) return;
  const squad = state.units.filter(u => u.team === 'friendly' && !u.dead && !u.crossed && u.health > 0 && infantry(u));
  const groups = new Map<number, number>();
  for (const [key, ids] of orders.groups) {
    for (const id of ids) groups.set(id, (groups.get(id) ?? 0) | (1 << key));
  }
  const withdrawing = new Set(squad.filter(u => {
    if (u.panicTicks) return true;
    const goal = orders.fallback.get(u.id);
    return goal && u.path.length && u.moveGoal && Math.hypot(goal.x - u.moveGoal.x, goal.y - u.moveGoal.y) <= 48;
  }));
  for (const u of squad) {
    let familiar = 0, mentor = false, alarm = false;
    for (const ally of squad) {
      if (ally === u || !nearby(u, ally)) continue;
      if (withdrawing.has(ally)) { alarm = true; continue; }
      if (ally.pinned) continue;
      if (veteran(ally) && ally.morale > CONFIG.morale.shakenThreshold) mentor = true;
      if ((groups.get(u.id) ?? 0) & (groups.get(ally.id) ?? 0)) familiar++;
    }
    // A pair builds cohesion over time. Separation erodes it twice as fast.
    u.cohesion = Math.max(0, Math.min(100, (u.cohesion ?? 0) + (familiar ? 5 : -10) * dt));
    const pressure = u.pinned || u.suppression > CONFIG.suppression.recoverThreshold;
    const engaged = pressure || u.targetId != null || u.burstRemaining > 0;
    u.fatigue = Math.max(0, Math.min(100, (u.fatigue ?? 0) + dt *
      (engaged ? (pressure ? 1.5 : 1) : u.path.length ? -.5 : -3)));
    const support = u.cohesion / 100 + (mentor ? 1 : 0);
    const loss = alarm ? (veteran(u) ? 2 : 5) : 0;
    u.morale = Math.max(0, Math.min(100, u.morale + (support - loss) * dt));
    const threshold = CONFIG.morale.rattledThreshold * (veteran(u) ? .5 : 1);
    if (!u.composureTicks && !u.panicTicks && u.morale <= threshold && (alarm || engaged)) {
      u.panicTicks = (veteran(u) ? 1 : 2) * CONFIG.tickRate;
      u.burstRemaining = 0;
      u.targetId = null;
      delete u.roleDuty;
    }
  }
}
