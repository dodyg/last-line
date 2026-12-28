import { SelfPreservation } from './self-preservation';
import { CONFIG } from '../content/config';
import { fieldHeight } from '../content/map-sizes';
import type { FieldOrders } from './tactics';
import type { SimState, Unit, Vec2 } from './types';

type Calls = 'veterans' | 'everyone' | 'manual';

export function actingLeader(units: readonly Unit[]): Unit | undefined {
  const priority = (u: Unit) => u.role === 'officer' ? 2 : u.squadLeader ? 1 : 0;
  let leader: Unit | undefined;
  for (const u of units) {
    if (u.dead || u.panicTicks || u.crossed || u.health <= 0 || u.team !== 'friendly') continue;
    if (!leader || priority(u) > priority(leader) ||
      (priority(u) === priority(leader) && (u.xp > leader.xp || (u.xp === leader.xp && u.id < leader.id)))) leader = u;
  }
  return leader;
}

export class SquadAutonomy {
  readonly protection = new SelfPreservation();
  care: Calls = 'veterans';
  resupply: Calls = 'veterans';
  urgentFirst = false;
  regroup = false;
  retreat = 0;
  private readonly retry = new Map<number, number>();

  eligible(policy: Calls, u: Unit): boolean {
    return policy === 'everyone' || (policy === 'veterans' && u.xp >= CONFIG.automaticSupport.unlockXp);
  }

  update(state: SimState, orders: FieldOrders, move: (ids: number[], pos: Vec2) => boolean): void {
    if ((!this.regroup && !this.retreat) || state.ticks % CONFIG.tickRate) return;
    const members = state.units.filter(u => u.team === 'friendly' && !u.dead && !u.crossed && u.health > 0);
    const busy = new Set(orders.list.flatMap(step => step.command.unitIds));
    const free = (u: Unit) => !busy.has(u.id) && !u.panicTicks && !u.pinned && !u.path.length && !u.buildingOrder &&
      !u.buildingPosition && !u.patrol && !u.ambush && !u.roleDuty && !u.dodgingStrike &&
      u.medicalTargetId === undefined && u.supplyTargetId === undefined && (this.retry.get(u.id) ?? 0) <= state.ticks;
    const dispatch = (ids: number[], pos: Vec2) => {
      const ok = move(ids, pos);
      for (const id of ids) {
        busy.add(id);
        this.retry.set(id, state.ticks + (ok ? 5 : 2) * CONFIG.tickRate);
      }
    };
    const recalls = new Map<Vec2, number[]>();
    for (const u of members) {
      if (u.health > this.retreat || !orders.fallback.has(u.id)) continue;
      const p = orders.fallback.get(u.id)!;
      if (free(u) && Math.hypot(u.pos.x - p.x, u.pos.y - p.y) > 48) {
        const ids = recalls.get(p) ?? [];
        ids.push(u.id);
        recalls.set(p, ids);
      }
      busy.add(u.id);
    }
    for (const [p, ids] of recalls) dispatch(ids, p);
    if (!this.regroup) return;
    for (const ids of orders.groups.values()) {
      const group = members.filter(u => ids.includes(u.id) && !busy.has(u.id));
      const leader = actingLeader(group);
      if (!leader || leader.path.length || leader.pinned || leader.buildingPosition) continue;
      const lost = group.filter(u => free(u) && Math.hypot(u.pos.x - leader.pos.x, u.pos.y - leader.pos.y) > 145);
      if (lost.length) dispatch(lost.map(u => u.id), {
        x: leader.pos.x, y: leader.pos.y > fieldHeight(state.terrain) - 50 ? leader.pos.y - 36 : leader.pos.y + 36,
      });
    }
  }
}
