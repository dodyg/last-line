import { commandLink } from './command-link';
import { SquadAutonomy } from './autonomy';
import { CONFIG } from '../content/config';
import type { Command, CommandResult, SimState, Vec2 } from './types';

export const formations = ['compact', 'line', 'column', 'wedge', 'spread'] as const;
export type Formation = typeof formations[number];

export function layout(centre: Vec2, count: number, shape: Formation, field: { width: number; height: number } = CONFIG.field): Vec2[] {
  const slots: Vec2[] = [];
  if (shape === 'compact') return slots;
  const step = CONFIG.formation.spacing;
  const cols = Math.ceil(Math.sqrt(count));
  for (let i = 0; i < count; i++) {
    const offset = i - (count - 1) / 2;
    let x = 0, y = 0;
    if (shape === 'line') x = offset;
    if (shape === 'column') y = offset;
    if (shape === 'wedge') {
      const rank = Math.ceil(i / 2);
      x = rank * (i % 2 ? -1 : 1);
      y = rank - Math.floor(count / 2) / 2;
    }
    if (shape === 'spread') {
      x = (i % cols - (cols - 1) / 2) * 1.8;
      y = (Math.floor(i / cols) - (Math.ceil(count / cols) - 1) / 2) * 1.8;
    }
    slots.push({ x: centre.x + x * step, y: centre.y + y * step });
  }
  // Slide the entire shape in from the edge before snapping individual slots.
  const xs = slots.map(p => p.x), ys = slots.map(p => p.y);
  const dx = Math.max(0, 6 - Math.min(...xs)) + Math.min(0, field.width - 6 - Math.max(...xs));
  const dy = Math.max(0, 6 - Math.min(...ys)) + Math.min(0, field.height - 6 - Math.max(...ys));
  for (const p of slots) { p.x += dx; p.y += dy; }
  return slots;
}

type SquadCommand = Extract<Command, { unitIds: readonly number[] }>;
export interface Order { command: SquadCommand; wait: boolean; readyAt?: number }
type Apply = (cmd: Command) => CommandResult;
const accepted = { ok: true };

/** Field orders belong to the current sector. Drafts never mutate the live route. */
export class FieldOrders {
  advanced = false;
  readonly autonomy = new SquadAutonomy();
  formation: Formation = 'compact';
  readonly groups = new Map<number, number[]>();
  readonly fallback = new Map<number, Vec2>();
  private live: Order[] = [];
  private draft: Order[] | null = null;
  private readonly teams = new Map<number, number[]>();
  private readonly pace = new Map<number, number>();
  revision = 0;
  warning = '';

  get planning(): boolean { return this.draft !== null; }
  get list(): Order[] { return this.draft ?? this.live; }

  begin(): void {
    if (this.planning) return;
    this.draft = structuredClone(this.live);
    this.revision++;
  }

  finish(commit: boolean): void {
    if (commit && this.draft) this.live = this.draft;
    this.draft = null;
    this.revision++;
  }

  remove(index: number): void {
    if (index < 0 || index >= this.list.length) return;
    this.list.splice(index, 1);
    this.revision++;
  }

  private replace(ids: readonly number[], keepImmediate = false): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const { command: cmd, wait } = this.list[i]!;
      if (keepImmediate && !wait && (cmd.type === 'posture' || cmd.type === 'fireOrder' || cmd.type === 'pace')) continue;
      if (!cmd.unitIds.some(id => ids.includes(id))) continue;
      cmd.unitIds = cmd.unitIds.filter(id => !ids.includes(id));
      if (!cmd.unitIds.length) this.list.splice(i, 1);
      this.revision++;
    }
  }

  issue(input: Command, apply: Apply): CommandResult {
    const cmd = input.type === 'move' ? { type: 'moveGroup' as const, unitIds: [input.unitId], pos: input.pos } : input;
    if (!('unitIds' in cmd)) {
      if (this.planning) return { ok: false, reason: 'Execute or discard the plan before using this command.' };
      return apply(input);
    }
    const move = cmd.type === 'moveGroup';
    const append = move && !!cmd.append;
    const replaces = move || cmd.type === 'patrol' || cmd.type === 'garrison' || cmd.type === 'leaveBuilding';
    if (this.planning || append || this.advanced) {
      if (!cmd.unitIds.length) return { ok: false, reason: 'Select a squad first.' };
      if (this.list.length >= 48) return { ok: false, reason: 'Order list full. Remove a step first.' };
      if (replaces && !append) this.replace(cmd.unitIds, true);
      const afterMove = !move && !replaces && this.list.some(step => step.command.type === 'moveGroup'
        && step.command.unitIds.some(id => cmd.unitIds.includes(id)));
      this.list.push({ command: structuredClone(cmd), wait: append || afterMove });
      this.revision++;
      return accepted;
    }
    const result = apply(input);
    if (result.ok && replaces) {
      this.replace(cmd.unitIds);
      this.bind(cmd);
    }
    return result;
  }

  private bind(cmd: SquadCommand): void {
    for (const id of cmd.unitIds) {
      this.teams.delete(id);
      this.pace.delete(id);
      if (cmd.type === 'moveGroup' && cmd.formation && cmd.formation !== 'compact' && cmd.unitIds.length > 1) {
        this.teams.set(id, cmd.unitIds);
      }
    }
  }

  speed(id: number): number { return this.pace.get(id) ?? 1; }

  advance(state: SimState, apply: Apply): void {
    if (this.planning || (!this.live.length && (!this.teams.size || state.ticks % 6))) return;
    const members = state.units.filter(u => u.team === 'friendly' && !u.dead && u.health > 0 && !u.crossed);
    const blocked = new Set<number>();
    for (let i = 0; i < this.live.length;) {
      const step = this.live[i]!;
      const { command, wait } = step;
      const units = members.filter(u => command.unitIds.includes(u.id));
      if (units.some(u => blocked.has(u.id) || u.panicTicks || (wait && (u.path.length > 0 || u.pinned)))) {
        for (const u of units) blocked.add(u.id);
        i++;
        continue;
      }
      if (this.advanced && units.length) {
        // Sample the link when transmission starts. Changing coverage cannot
        // repeatedly reset a command already in flight.
        step.readyAt ??= state.ticks + commandLink(members, units).delay;
        if (state.ticks < step.readyAt) {
          for (const u of units) blocked.add(u.id);
          i++;
          continue;
        }
      }
      this.live.splice(i, 1);
      this.revision++;
      if (!units.length) continue;
      command.unitIds = command.unitIds.filter(id => units.some(u => u.id === id));
      const result = apply(command);
      if (!result.ok) {
        this.warning = result.reason ?? 'Order unavailable.';
        this.replace(command.unitIds);
        i = 0;
      } else if (command.type === 'moveGroup' || command.type === 'patrol' || command.type === 'garrison' || command.type === 'leaveBuilding') {
        this.bind(command);
      }
    }
    if (!this.teams.size || state.ticks % 6) return;
    for (const [id, team] of this.teams) {
      const unit = members.find(u => u.id === id);
      if (!unit?.path.length) { this.teams.delete(id); this.pace.delete(id); continue; }
      let nearest = Infinity;
      for (const ally of members) {
        if (ally.id === id || !team.includes(ally.id)) continue;
        nearest = Math.min(nearest, Math.hypot(ally.pos.x - unit.pos.x, ally.pos.y - unit.pos.y));
      }
      this.pace.set(id, nearest <= 52 ? 1.04 : nearest > 105 && nearest < Infinity ? .94 : 1);
    }
  }
}
