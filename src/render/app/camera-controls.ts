import type { GameController } from '../../game/controller';
import type { BattleRenderer3D } from '../BattleRenderer3D';
import type { SimState } from '../../simulation/types';

const byId = (id: string) => document.getElementById(id)!;

/** Optional camera tools are independent of saved state and simulation time. */
export class CameraControls {
  private readonly events = new AbortController();
  private readonly menu = byId('camera-panel');
  private readonly toggle = byId('camera-toggle');
  private readonly follow = byId('camera-follow');
  private readonly angle = byId('camera-angle') as HTMLInputElement;
  private readonly heading = byId('camera-heading') as HTMLInputElement;
  private readonly zoom = byId('camera-scale') as HTMLInputElement;
  private readonly exit = byId('camera-exit');
  private mode: 'photo' | 'tour' | null = null;
  private elapsed = 0;
  private following = false;
  private targetZoom = 1;
  private vx = 0;
  private vy = 0;
  private current: SimState | null = null;
  private opener: HTMLElement | null = null;
  private lastMove = 0;

  constructor(private renderer: BattleRenderer3D, private controller: GameController) {
    const signal = this.events.signal;
    const click = (id: string, action: () => void) => byId(id).addEventListener('click', action, { signal });
    click('camera-toggle', () => this.open(Boolean(this.menu.hidden)));
    click('camera-close', () => this.open(false));
    click('camera-reset', () => this.reset());
    click('camera-follow', () => {
      this.setFollow(!this.following);
      if (this.following) this.zoomTo(Math.max(this.targetZoom, 2));
    });
    click('camera-photo', () => this.enter('photo'));
    for (const id of ['camera-tour', 'camera-intro', 'camera-outro']) click(id, () => this.enter('tour'));
    click('camera-exit', () => this.leave());
    this.zoom.addEventListener('input', () => this.zoomTo(this.zoom.valueAsNumber), { signal });
    for (const control of [this.angle, this.heading]) control.addEventListener('input', () => {
      renderer.setOrbit(this.heading.valueAsNumber, this.angle.valueAsNumber);
    }, { signal });
    document.addEventListener('dblclick', event => {
      const row = (event.target as Element).closest<HTMLButtonElement>('.roster-soldier');
      const unit = row && controller.battlefieldState?.units.find(u => u.id === Number(row.dataset.unitId));
      if (!unit || unit.dead) return;
      this.stopPan();
      this.setFollow(false);
      this.zoomTo(Math.max(this.targetZoom, 2.5), true);
      renderer.centerOn(unit.pos, 1);
    }, { signal });
    window.addEventListener('keydown', event => {
      if (!this.exclusive && this.menu.hidden) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (this.exclusive) this.leave(); else this.open(false);
      } else if (this.exclusive || this.menu.contains(event.target as Node)) {
        event.stopImmediatePropagation();
        if (this.exclusive && event.key === 'Tab') { event.preventDefault(); this.exit.focus(); }
      }
    }, { signal, capture: true });
    for (const type of ['pointermove', 'pointerdown']) window.addEventListener(type, () => {
      if (this.mode === 'photo') {
        this.elapsed = 0;
        this.exit.classList.remove('idle');
      }
    }, { signal });
    window.addEventListener('blur', () => { this.stopPan(); if (this.exclusive) this.leave(); }, { signal });
  }

  get exclusive(): boolean { return this.mode !== null; }
  get touring(): boolean { return this.mode === 'tour'; }
  get tracking(): boolean { return this.following; }

  private open(show: boolean): void {
    this.menu.hidden = !show;
    this.toggle.setAttribute('aria-expanded', String(show));
    if (show) this.zoom.value = String(this.targetZoom);
  }

  private setFollow(on: boolean): void {
    this.following = on;
    this.follow.setAttribute('aria-pressed', String(on));
    this.follow.textContent = on ? 'Stop following' : 'Follow unit';
  }

  reset(): void {
    this.stopPan();
    this.setFollow(false);
    this.targetZoom = 1;
    this.heading.value = '0'; this.angle.value = '16'; this.zoom.value = '1';
    this.renderer.resetCamera();
  }

  zoomBy(multiplier: number, immediate = false): void {
    this.zoomTo(this.targetZoom * multiplier, immediate);
  }

  private zoomTo(value: number, immediate = false): void {
    this.targetZoom = Math.min(3.5, Math.max(1, value));
    this.zoom.value = String(this.targetZoom);
    const current = this.renderer.getZoom();
    this.renderer.setZoom(immediate || this.targetZoom === 1 || this.controller.prefs.reducedMotion
      ? this.targetZoom : current + (this.targetZoom - current) * .55);
    if (this.targetZoom === 1) { this.stopPan(); this.setFollow(false); }
  }

  focusPoint(pos: { x: number; y: number }): void {
    this.stopPan();
    this.setFollow(false);
    this.zoomTo(Math.max(this.targetZoom, 2), true);
    this.renderer.centerOn(pos, 1);
  }

  stopPan(): void { this.vx = this.vy = 0; }

  /** Move the camera without adding drag inertia, for held keyboard panning. */
  panBy(x: number, y: number, width: number, height: number): void {
    if (this.following) this.setFollow(false);
    this.renderer.panByScreenPixels(x, y, width, height);
  }

  pan(x: number, y: number, width: number, height: number): void {
    this.panBy(x, y, width, height);
    this.vx = Math.max(-25, Math.min(25, x));
    this.vy = Math.max(-25, Math.min(25, y));
    this.lastMove = performance.now();
  }

  private enter(mode: 'photo' | 'tour'): void {
    if (!this.controller.battlefieldState) return;
    this.opener = document.activeElement as HTMLElement;
    this.open(false);
    this.stopPan();
    this.mode = mode; this.elapsed = 0;
    this.renderer.cleanView = true;
    document.body.classList.add('clean-view');
    this.exit.textContent = mode === 'tour' ? 'Skip flyover' : 'Exit photo';
    this.exit.classList.remove('idle');
    this.exit.hidden = false;
    this.exit.focus({ preventScroll: true });
  }

  private leave(): void {
    if (this.touring) this.reset();
    this.mode = null;
    this.renderer.cleanView = false;
    this.exit.hidden = true;
    document.body.classList.remove('clean-view');
    (this.opener?.offsetParent ? this.opener : this.toggle).focus({ preventScroll: true });
  }

  update(ms: number, dragging: boolean): void {
    const state = this.controller.battlefieldState;
    if (this.current !== state) {
      this.current = state;
      if (this.exclusive) this.leave();
      this.reset(); this.open(false);
    }
    if (!state) return;
    const dt = Math.min(.1, ms * .001), reduced = this.controller.prefs.reducedMotion;
    if (this.mode === 'photo') {
      this.elapsed += dt;
      this.exit.classList.toggle('idle', this.elapsed > 2);
    }
    if (this.touring) {
      this.elapsed += dt;
      const t = Math.min(1, this.elapsed / 7);
      const eased = .5 - .5 * Math.cos(Math.PI * t);
      if (reduced) { if (this.elapsed === dt) this.renderer.resetCamera(); }
      else {
        this.renderer.setOrbit(-24 + eased * 48, 50 - eased * 20);
        this.renderer.setZoom(2.35 - .99 * eased);
        this.renderer.centerOn({ x: 480, y: 560 - 365 * eased }, 1);
      }
      if (t >= 1) this.leave();
      return;
    }
    const factor = reduced ? 1 : 1 - Math.exp(-dt * 18);
    const currentZoom = this.renderer.getZoom();
    const diff = this.targetZoom - currentZoom;
    if (diff) this.renderer.setZoom(Math.abs(diff) < .001 ? this.targetZoom : currentZoom + diff * factor);
    if (!this.menu.hidden) this.follow.toggleAttribute('disabled', !this.controller.selectionIds.length);
    if (this.following && !this.exclusive) {
      const unit = state.units.find(u => u.id === this.controller.selectionIds[0]);
      if (unit && !unit.dead && !unit.crossed) this.renderer.centerOn(unit.pos, factor);
      else this.setFollow(false);
    }
    if (!dragging && (this.vx || this.vy)) {
      if (reduced || performance.now() - this.lastMove > 180 || Math.abs(this.vx) + Math.abs(this.vy) < .3) this.stopPan();
      else {
        const canvas = this.renderer.canvas;
        this.renderer.panByScreenPixels(this.vx * dt * 26, this.vy * dt * 26, canvas.clientWidth, canvas.clientHeight);
        this.vx *= 1 - factor; this.vy *= 1 - factor;
      }
    }
  }

  destroy(): void {
    if (this.exclusive) this.leave();
    this.events.abort();
  }
}
