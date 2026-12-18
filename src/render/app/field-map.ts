import { activeOfficer } from '../../simulation/command-link';
import { waveStyle } from '../../simulation/wave-style';
import { TERRAIN_KIND } from '../../simulation/terrain';
import { CONFIG } from '../../content/config';
import { battlefieldMetrics } from '../../content/map-sizes';
import type { GameController } from '../../game/controller';
import { soldierName } from '../../simulation/soldiers';
import type { SimState, Unit, Vec2 } from '../../simulation/types';
import type { CameraControls } from './camera-controls';

export function concealed(unit: Unit, tick: number): boolean {
  return unit.team === 'enemy' && (unit.role === 'infiltrator' || unit.role === 'sharpshooter')
    && (unit.detectedUntil ?? 0) <= tick && (unit.revealedUntil ?? 0) <= tick;
}

const get = (name: string) => document.getElementById(name)!;
export class FieldMap {
  private readonly abort = new AbortController();
  private readonly map = get('mini-map') as HTMLCanvasElement;
  private readonly layer = get('intel-layer') as HTMLCanvasElement;
  private readonly select = get('map-layer') as HTMLSelectElement;
  private readonly panel = get('map-panel');
  private readonly alert = get('map-alert');
  private readonly contacts = new Map<number, { pos: Vec2; tick: number }>();
  private last = -Infinity;
  private current?: SimState;
  private attention?: Unit;
  private seed = -1;

  constructor(private game: GameController, camera: CameraControls, private project: (p: Vec2) => Vec2 | null) {
    const signal = this.abort.signal;
    get('map-toggle').addEventListener('click', () => {
      this.panel.hidden = !this.panel.hidden;
      get('map-toggle').setAttribute('aria-expanded', String(!this.panel.hidden));
      if (!this.panel.hidden) { get('camera-close').click(); get('order-close').click(); }
      this.last = -Infinity;
    }, { signal });
    for (const key of ['camera-toggle', 'order-open']) get(key).addEventListener('click', () => {
      if (!this.panel.hidden) get('map-toggle').click();
    }, { signal });
    this.map.addEventListener('click', e => {
      const rect = this.map.getBoundingClientRect();
      const metrics = this.current ? battlefieldMetrics(this.current.terrain) : battlefieldMetrics({ cols: 40, rows: 30, cell: CONFIG.terrain.cell });
      const pos = { x: (e.clientX - rect.left) * metrics.width / rect.width, y: (e.clientY - rect.top) * metrics.height / rect.height };
      let nearest: Unit | undefined, radius = 38;
      for (const u of this.current?.units ?? []) {
        if (u.team !== 'friendly' || u.dead || u.crossed) continue;
        const d = Math.hypot(u.pos.x - pos.x, u.pos.y - pos.y);
        if (d < radius) { nearest = u; radius = d; }
      }
      if (nearest) game.setSelection([nearest.id]);
      camera.focusPoint(nearest?.pos ?? pos);
    }, { signal });
    this.alert.addEventListener('click', () => {
      if (!this.attention) return;
      game.setSelection([this.attention.id]);
      camera.focusPoint(this.attention.pos);
    }, { signal });
  }

  update(now: number): void {
    if (now - this.last < (this.panel.hidden ? 350 : 130)) return;
    this.last = now;
    const sim = this.game.tacticalSim;
    get('field-map').hidden = !sim;
    this.layer.hidden = !sim || this.panel.hidden || this.select.value === 'none';
    if (!sim) { this.alert.hidden = true; return; }
    const s = sim.state;
    if (this.current !== s || this.seed !== s.seed) {
      this.contacts.clear();
      this.current = s;
      this.seed = s.seed;
    }
    const friends: Unit[] = [];
    for (const u of s.units) {
      if (u.dead || u.crossed || u.health <= 0) { this.contacts.delete(u.id); continue; }
      if (u.team === 'friendly') friends.push(u);
      else if (!concealed(u, s.ticks)) {
        const record = this.contacts.get(u.id);
        if (record) { record.tick = s.ticks; record.pos.x = u.pos.x; record.pos.y = u.pos.y; }
        else this.contacts.set(u.id, { pos: { ...u.pos }, tick: s.ticks });
      }
    }
    for (const [id, record] of this.contacts) if (s.ticks - record.tick > 8 * CONFIG.tickRate) this.contacts.delete(id);
    this.attention = friends.find(u => u.health <= 30) ?? friends.find(u => u.panicTicks) ?? friends.find(u => u.pinned);
    this.alert.hidden = !this.attention;
    if (this.attention) this.alert.textContent = soldierName(s.baseTerrainSeed, this.attention.id) +
      (this.attention.health <= 30 ? ' · Wounded' : this.attention.panicTicks ? ' · Panic' : ' · Pinned') + ' ↗';
    if (this.panel.hidden) return;
    get('wave-style').textContent = 'Wave ' + (s.scheduler.waveIndex + 1) + ' · ' + waveStyle(s);
    const metrics = battlefieldMetrics(s.terrain);
    const mapHeight = Math.round(240 * metrics.height / metrics.width);
    if (this.map.width !== 240 || this.map.height !== mapHeight) {
      this.map.width = 240;
      this.map.height = mapHeight;
    }
    const ctx = this.map.getContext('2d')!;
    ctx.fillStyle = '#36452f'; ctx.fillRect(0, 0, this.map.width, this.map.height);
    const scale = this.map.width / metrics.width;
    const { cell, cols, kinds } = s.terrain;
    ctx.fillStyle = '#49788a';
    kinds?.forEach((kind, i) => {
      if (kind === TERRAIN_KIND.river) ctx.fillRect(i % cols * cell * scale, Math.floor(i / cols) * cell * scale, cell * scale, cell * scale);
    });
    for (const b of s.buildings) {
      ctx.fillStyle = b.destroyed ? '#62564b' : '#a59579';
      ctx.fillRect(b.pos.x * scale, b.pos.y * scale, b.cols * s.terrain.cell * scale, b.rows * s.terrain.cell * scale);
    }
    const dot = (p: Vec2, color: string, radius: number) => {
      ctx.fillStyle = color; ctx.beginPath(); ctx.arc(p.x * scale, p.y * scale, radius, 0, Math.PI * 2); ctx.fill();
    };
    for (const record of this.contacts.values()) {
      const age = (s.ticks - record.tick) / CONFIG.tickRate;
      ctx.globalAlpha = 1 - age / 8;
      dot(record.pos, age ? '#ffbd64' : '#ff8068', 2);
    }
    ctx.globalAlpha = 1;
    if (this.select.value === 'morale') {
      for (const u of friends) {
        if (u.panicTicks || u.morale <= CONFIG.morale.shakenThreshold || (u.fatigue ?? 0) >= 70)
          dot(u.pos, u.panicTicks ? '#ff5353' : '#ffab54', 6);
      }
    }
    if (sim.orders.advanced) {
      ctx.strokeStyle = '#ffe09b';
      for (const officer of friends.filter(activeOfficer)) {
        ctx.beginPath();
        ctx.arc(officer.pos.x * scale, officer.pos.y * scale, CONFIG.morale.officerAuraRange * scale, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    for (const u of friends) dot(u.pos, this.game.selectionIds.includes(u.id) ? '#ffdd70' : '#85ccff', 3.5);
    if (this.layer.hidden) { get('map-key').textContent = 'Blue · select   Amber · last seen   Tap to focus'; return; }
    const mode = this.select.value, selected = this.game.selectedUnits();
    get('map-key').textContent = mode === 'sight' ? selected.length ? 'Blue · estimated visible ground' : 'Select an observer'
      : mode === 'cover' ? 'Green · potential cover, varies by direction'
      : mode === 'concealment' ? 'Gold · vegetation concealment' : 'Top to bottom · Morale, stamina, fatigue, cohesion';
    const bounds = this.layer.getBoundingClientRect();
    this.layer.width = Math.round(bounds.width); this.layer.height = Math.round(bounds.height);
    const paint = this.layer.getContext('2d')!;
    if (mode === 'morale') {
      for (const u of friends) {
        const p = this.project(u.pos);
        if (!p) continue;
        const x = p.x - bounds.left - 14, y = p.y - bounds.top - 34;
        const infantry = !['vehicle', 'gun_truck', 'jeep_transport', 'troop_transport'].includes(u.role) && u.aboardJeepId === undefined;
        paint.fillStyle = u.panicTicks ? '#a52e22' : '#10211f';
        paint.fillRect(x-1, y-1, 30, infantry ? 17 : 9);
        paint.fillStyle = u.morale < 35 ? '#ff9763' : '#81ea9f'; paint.fillRect(x,y,u.morale * .28,3);
        paint.fillStyle = '#86caff'; paint.fillRect(x,y+4,(u.stamina ?? 1) * 28,3);
        if (infantry) {
          paint.fillStyle = '#ffad54'; paint.fillRect(x,y+8,(u.fatigue ?? 0) * .28,3);
          paint.fillStyle = '#d7acff'; paint.fillRect(x,y+12,(u.cohesion ?? 0) * .28,3);
        }
      }
      return;
    }
    // Use interior points: the full-width/height edge is outside the renderer's field bounds.
    const halfWidth = metrics.width / 2, halfHeight = metrics.height / 2;
    const o = this.project({x:0,y:0}), a = this.project({x:halfWidth,y:0}), b = this.project({x:0,y:halfHeight});
    if (!o || !a || !b) return;
    paint.setTransform((a.x-o.x)/halfWidth,(a.y-o.y)/halfWidth,(b.x-o.x)/halfHeight,(b.y-o.y)/halfHeight,o.x-bounds.left,o.y-bounds.top);
    paint.fillStyle = mode === 'cover' ? '#68f498' : mode === 'concealment' ? '#ffcd55' : '#83d4ff';
    const spacing = mode === 'sight' ? 30 : s.terrain.cell;
    for (let x=spacing/2; x<metrics.width; x+=spacing) for (let y=spacing/2; y<metrics.height; y+=spacing) {
      const pos = {x,y};
      const amount = mode === 'cover' ? sim.groundCover(pos)
        : mode === 'concealment' ? sim.groundConcealment(pos) * 3 : selected.some(u => sim.visibleGround(u,pos)) ? .56 : 0;
      if (amount) { paint.globalAlpha = amount * .43; paint.fillRect(x-spacing/2,y-spacing/2,spacing,spacing); }
    }
  }

  destroy(): void { this.abort.abort(); }
}
