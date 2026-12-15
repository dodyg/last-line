import { CONFIG } from '../content/config';
import { dist, hasDirectionalCover, isInTrench } from './combat';
import { elevationTraversal } from './elevation';
import { landscapeAt } from './landscape-cover';
import { cellCenter, isCellBlocked, posToCol, posToRow, TERRAIN_KIND } from './terrain';
import type { FieldOrders } from './tactics';
import type { SimState, Unit, Vec2 } from './types';

export type Initiative = 'hold' | 'adaptive' | 'autonomous';
const period = Math.round(CONFIG.tickRate / 2);

// Cache nearby cell offsets. Destroyed trees, new
// structures and blocked cells must be visible on the next decision.
const offsets: Vec2[] = [];
for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) offsets.push({ x, y });
offsets.sort((a, b) => a.x ** 2 + a.y ** 2 - b.x ** 2 - b.y ** 2);

function clearStep(s: SimState, from: Vec2, to: Vec2): boolean {
  const t = s.terrain;
  const steps = Math.ceil(dist(from, to) / (t.cell / 4));
  let prev = from;
  for (let i = 1; i <= steps; i++) {
    const p = { x: from.x + (to.x - from.x) * i / steps, y: from.y + (to.y - from.y) * i / steps };
    const x = posToCol(t, p.x), y = posToRow(t, p.y);
    if (isCellBlocked(t, x, y) || isCellBlocked(t, posToCol(t, prev.x), y) ||
        isCellBlocked(t, x, posToRow(t, prev.y)) || t.kinds?.[y * t.cols + x] === TERRAIN_KIND.river ||
        !elevationTraversal(t, prev, p).allowed) return false;
    prev = p;
  }
  return true;
}

function protectionAt(s: SimState, p: Vec2, target: Unit | null): number {
  const t = s.terrain;
  if (s.bunkers.some(b => dist(b.pos, p) <= CONFIG.bunker.occupyRadius) || isInTrench(s.trenches, p, CONFIG)) return 3;
  if (target && hasDirectionalCover(s.sandbags, p, target.pos, CONFIG, s.trenches, t)) return 2;
  const layer = landscapeAt(s, p, target?.pos);
  // Only substantial hard cover outranks ordinary vegetation.
  if (layer.cover >= .5) return 2;
  return layer.concealment > 0 ? 1 : 0;
}

interface Sidestep { goal: Vec2; mode: Initiative; expires: number }

// Separate from the player's route. A new order can take over immediately.
export class SelfPreservation {
  mode: Initiative = 'adaptive';
  private readonly steps = new WeakMap<Unit, Sidestep>();

  destination(s: SimState, orders: FieldOrders, u: Unit, target: Unit | null): Vec2 | undefined {
    const step = this.steps.get(u);
    if (!step && (s.ticks + u.id) % period) return;
    if (this.mode === 'hold' || u.path.length || u.pinned || u.panicTicks || u.ambush || u.patrol ||
        u.buildingOrder || u.buildingPosition || u.clearBuilding || u.bridgePosition || u.dodgingStrike ||
        u.roleDuty || u.fireOrder === 'seekGunfire' || u.medicalTargetId !== undefined || u.supplyTargetId !== undefined ||
        u.pendingWeaponId !== undefined || (u.upgradeTimer ?? 0) > 0 ||
        orders.list.some(o => o.command.unitIds.includes(u.id)) ||
        s.constructionSites.some(site => site.builderId === u.id)) {
      if (step) this.steps.delete(u);
      return;
    }
    if (step) {
      if (step.mode === this.mode && step.expires > s.ticks && dist(u.pos, step.goal) > .1 &&
          ((s.ticks + u.id) % period || (clearStep(s, u.pos, step.goal) && protectionAt(s, step.goal, target)))) return step.goal;
      this.steps.delete(u);
      return;
    }
    // Adaptive soldiers keep their slot on first contact. A near miss or
    // sustained pressure can prompt a move before they become pinned.
    if (this.mode === 'adaptive' ? u.suppression <= CONFIG.suppression.recoverThreshold : !target && !u.suppression) return;
    const veteran = u.xp >= CONFIG.automaticSupport.unlockXp;
    const shaken = u.morale <= CONFIG.morale.shakenThreshold;
    const autonomous = this.mode === 'autonomous';
    const range = (autonomous ? 60 : 30) * (1 - (u.fatigue ?? 0) * .003);
    const t = s.terrain, col = posToCol(t, u.pos.x), row = posToRow(t, u.pos.y);
    if (protectionAt(s, u.pos, target)) return;
    let goal: Vec2 | undefined, best = 0;
    for (const offset of offsets) {
      const x = col + offset.x, y = row + offset.y;
      if (isCellBlocked(t, x, y)) continue;
      const p = cellCenter(t, x, y), distance = dist(u.pos, p);
      if (distance > range || (u.moveGoal && dist(u.moveGoal, p) > range)) continue;
      const value = protectionAt(s, p, target);
      if (!value) continue;
      // Veterans weigh stronger cover more heavily. Shaken soldiers prefer
      // the shortest move. Never move closer to a contact when shaken.
      if (shaken && target && dist(p, target.pos) < dist(u.pos, target.pos)) continue;
      const score = 1 + (value - 1) * (veteran ? 1 : .4) - distance / range * (shaken ? .95 : .75);
      if (score <= best || !clearStep(s, u.pos, p)) continue;
      if (s.units.some(other => other !== u && other.team === u.team && !other.dead && !other.crossed &&
          (dist(other.pos, p) < 14 || dist(this.steps.get(other)?.goal ?? other.moveGoal ?? other.pos, p) < 14))) continue;
      goal = p;
      best = score;
    }
    if (goal) this.steps.set(u, { goal, mode: this.mode, expires: s.ticks + 6 * CONFIG.tickRate });
    return goal;
  }
}
