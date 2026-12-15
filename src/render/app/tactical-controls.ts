import { commandLink } from '../../simulation/command-link';
import { CONFIG } from '../../content/config';
import { actingLeader } from '../../simulation/autonomy';
import type { GameController } from '../../game/controller';
import type { FieldOrders, Formation, Order } from '../../simulation/tactics';
import { fireOrdersForRole, type FireOrder, type Vec2 } from '../../simulation/types';

const el = (id: string) => document.getElementById('order-' + id)!;
type Target = 'move' | 'add' | 'set' | Order;

export class TacticalControls {
  private readonly abort = new AbortController();
  private readonly root = document.getElementById('field-orders')!;
  private readonly panel = el('panel');
  private readonly layer = document.getElementById('route-layer')!;
  private readonly shape = el('shape') as HTMLSelectElement;
  private readonly rule = el('rule') as HTMLSelectElement;
  private target: Target | null = null;
  private assigning = false;
  private current?: FieldOrders;
  private signature = '';
  private lastDraw = 0;
  private cursor?: Vec2;
  private slots: Vec2[] = [];
  private slotKey = '';

  constructor(private game: GameController, private project: (pos: Vec2) => Vec2 | null) {
    const signal = this.abort.signal;
    const click = (id: string, fn: () => void) => el(id).addEventListener('click', fn, { signal });
    for (const key of ['protection','care','resupply','retreat','triage','regroup']) el(key).addEventListener('change', () => {
      const policy = game.tacticalSim?.orders.autonomy;
      if (!policy) return;
      const input = el(key) as HTMLInputElement;
      if (key === 'protection') policy.protection.mode = input.value as typeof policy.protection.mode;
      else if (key === 'regroup') policy.regroup = input.checked;
      else if (key === 'retreat') policy.retreat = Number(input.value);
      else if (key === 'triage') policy.urgentFirst = input.value === 'urgent';
      else if (key === 'care' || key === 'resupply') policy[key] = input.value as typeof policy.care;
    }, { signal });
    el('advanced').addEventListener('change', () => {
      const orders = game.tacticalSim?.orders;
      if (!orders) return;
      orders.advanced = (el('advanced') as HTMLInputElement).checked;
      orders.revision++;
      game.tacticalNotice(orders.advanced ? 'Command delays enabled for this sector. Map shows officer coverage.' : 'Instant command restored.');
    }, { signal });
    click('open', () => this.open(this.panel.hidden === true));
    click('close', () => this.open(false));
    click('plan', () => this.togglePlan(true));
    click('discard', () => this.togglePlan(false));
    for (const mode of ['move', 'add', 'set'] as const) click(mode, () => this.arm(mode));
    click('return', () => this.fallBack());
    click('assign', () => {
      this.assigning = !this.assigning;
      el('assign').setAttribute('aria-pressed', String(this.assigning));
    });
    for (let i = 1; i <= 9; i++) {
      const button = document.createElement('button');
      button.textContent = String(i);
      button.addEventListener('click', () => this.group(i, this.assigning), { signal });
      el('groups').append(button);
    }
    this.shape.addEventListener('change', () => {
      const orders = game.tacticalSim?.orders;
      if (orders) orders.formation = this.shape.value as Formation;
    }, { signal });
    this.rule.addEventListener('change', () => {
      const sim = game.tacticalSim;
      if (!sim || !this.rule.value) return;
      const result = sim.command({ type: 'fireOrder', unitIds: [...game.selectionIds], order: this.rule.value as FireOrder });
      game.tacticalNotice(result.ok ? (sim.orders.planning ? 'Behavior queued.' : 'Behavior updated.') : result.reason!);
      this.rule.value = '';
    }, { signal });
    window.addEventListener('keydown', e => {
      if (!game.tacticalSim || document.body.classList.contains('clean-view') || e.altKey || e.metaKey ||
        (e.target as HTMLElement)?.closest?.('input, select, textarea, [contenteditable=true]')) return;
      const number = /^Digit[1-9]$/.test(e.code);
      if (Object.values(game.prefs.keys).includes(e.code)) return;
      if (number) {
        if (!e.repeat) this.group(Number(e.code.slice(-1)), e.ctrlKey);
      } else if (e.code === 'KeyP' && !e.ctrlKey) {
        if (!e.repeat) this.togglePlan(true);
      } else if (e.key === 'Escape' && (this.target || !this.panel.hidden)) {
        this.cancelTarget();
        this.open(false);
      } else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, { capture: true, signal });
  }

  private open(show: boolean): void {
    this.panel.hidden = !show;
    el('open').setAttribute('aria-expanded', String(show));
    this.assigning = false;
    el('assign').setAttribute('aria-pressed', 'false');
    this.signature = '';
    if (show) this.cancelTarget();
  }

  private togglePlan(commit: boolean): void {
    const orders = this.game.tacticalSim?.orders;
    if (!orders) return;
    this.game.cancelMode();
    this.cancelTarget();
    this.open(false);
    if (orders.planning) orders.finish(commit);
    else {
      orders.begin();
      this.game.tacticalNotice('Time frozen. Right-click to move, Shift + right-click to add a waypoint. P executes.');
    }
  }

  private group(n: number, assign: boolean): void {
    const orders = this.game.tacticalSim?.orders;
    if (!orders) return;
    if (assign) {
      if (this.game.selectionIds.length) orders.groups.set(n, [...this.game.selectionIds]);
      else orders.groups.delete(n);
      this.game.tacticalNotice(orders.groups.has(n) ? 'Group ' + n + ' assigned.' : 'Group ' + n + ' cleared.');
      this.assigning = false;
      el('assign').setAttribute('aria-pressed', 'false');
    } else {
      const ids = orders.groups.get(n);
      if (!ids) { this.game.tacticalNotice('Select soldiers and use Assign to set group ' + n + '.'); return; }
      this.game.cancelMode();
      this.cancelTarget();
      this.game.setSelection(ids);
      if (!this.game.selectionIds.length) orders.groups.delete(n);
    }
    this.signature = '';
  }

  private fallBack(): void {
    const sim = this.game.tacticalSim;
    if (!sim) return;
    const teams = new Map<Vec2, number[]>();
    for (const id of this.game.selectionIds) {
      const point = sim.orders.fallback.get(id);
      if (!point) continue;
      const ids = teams.get(point) ?? [];
      ids.push(id);
      teams.set(point, ids);
    }
    for (const [pos, ids] of teams) this.game.orderMoveGroup(ids, pos);
    this.open(false);
  }

  private arm(target: Target): void {
    this.game.cancelMode();
    this.open(false);
    this.target = target;
    el('hint').hidden = false;
    el('hint').textContent = (target === 'set' ? 'Set fallback' : target === 'move' ? 'Move' : target === 'add' ? 'Add waypoint' : 'Relocate waypoint') + ' · Tap map · Esc cancels';
  }

  private cancelTarget(): void {
    this.target = null;
    el('hint').hidden = true;
    this.slotKey = '';
  }

  point(pos?: Vec2): void { this.cursor = pos; }

  place(pos: Vec2): boolean {
    const sim = this.game.tacticalSim, target = this.target;
    if (!sim || !target) return false;
    if (target === 'set') {
      for (const id of this.game.selectionIds) sim.orders.fallback.set(id, pos);
      this.game.tacticalNotice('Fallback marked.');
      this.signature = '';
    } else if (typeof target === 'string') this.game.pointerRight(pos.x, pos.y, false, target === 'add');
    else if (target.command.type === 'moveGroup' && sim.orders.list.includes(target)) {
      target.command.pos = pos;
      sim.orders.revision++;
    }
    this.cancelTarget();
    return true;
  }

  private refresh(orders: FieldOrders): void {
    const ids = this.game.selectionIds;
    el('plan').textContent = orders.planning ? 'Execute' : 'Plan';
    el('plan').setAttribute('aria-pressed', String(orders.planning));
    el('discard').hidden = !orders.planning;
    el('open').textContent = 'Tactics' + (orders.list.length ? ' · ' + orders.list.length : '');
    this.shape.value = orders.formation;
    if (this.panel.hidden) return;
    (el('advanced') as HTMLInputElement).checked = orders.advanced;
    const policy = orders.autonomy;
    for (const key of ['care','resupply','retreat'] as const) (el(key) as HTMLSelectElement).value = String(policy[key]);
    const mode = policy.protection.mode;
    (el('protection') as HTMLSelectElement).value = mode;
    el('protection-hint').textContent = mode === 'hold' ? 'No cover moves or shell dodges. Orders still apply.'
      : mode === 'adaptive' ? 'Under pressure, idle infantry seek cover or foliage within 30 px.'
      : 'Idle infantry seek cover or foliage within 60 px on contact.';
    (el('regroup') as HTMLInputElement).checked = policy.regroup;
    (el('triage') as HTMLSelectElement).value = policy.urgentFirst ? 'urgent' : 'fifo';
    el('summary').textContent = (orders.planning ? 'Time frozen' : 'Live') + ' · ' + ids.length + ' selected';
    for (const key of ['move','add','set','rule']) el(key).toggleAttribute('disabled', !ids.length);
    el('return').toggleAttribute('disabled', !ids.some(id => orders.fallback.has(id)));
    const units = this.game.selectedUnits();
    for (const option of this.rule.options) option.disabled = !!option.value &&
      units.some(u => !fireOrdersForRole(u.role).includes(option.value as FireOrder));
    Array.from(el('groups').children).forEach((button, i) => {
      const group = orders.groups.get(i + 1);
      button.classList.toggle('assigned', !!group);
      button.setAttribute('aria-pressed', String(!!group && ids.length === group.length && ids.every(id => group.includes(id))));
    });
    const list = el('list');
    list.replaceChildren();
    if (!orders.list.length) list.textContent = 'No pending orders';
    orders.list.forEach((step, i) => {
      const li = document.createElement('li'), cmd = step.command;
      const label = document.createElement('button'), remove = document.createElement('button');
      const name = cmd.type === 'moveGroup' ? (cmd.fast ? 'Run' : 'Move') + ' · ' + (cmd.formation ?? 'compact')
        : cmd.type === 'fireOrder' ? cmd.order : cmd.type === 'posture' ? cmd.stance : cmd.type === 'pace' ? cmd.pace : cmd.type;
      label.textContent = (i + 1) + '. ' + name + ' (' + cmd.unitIds.length + ')';
      label.disabled = cmd.type !== 'moveGroup';
      label.title = 'Relocate waypoint';
      label.onclick = () => this.arm(step);
      remove.textContent = '×';
      remove.setAttribute('aria-label', 'Remove order ' + (i + 1));
      remove.onclick = () => orders.remove(orders.list.indexOf(step));
      li.append(label, remove);
      list.append(li);
    });
  }

  update(): void {
    const sim = this.game.tacticalSim;
    if (this.root.hidden !== !sim) this.root.hidden = !sim;
    if (!sim) { if (!this.layer.hidden) this.layer.hidden = true; return; }
    const orders = sim.orders;
    if (typeof this.target === 'object' && this.target && !orders.list.includes(this.target)) this.cancelTarget();
    if (orders !== this.current) {
      this.current = orders;
      this.open(false);
      this.cancelTarget();
    }
    const ids = this.game.selectionIds;
    if (this.panel.hidden && !this.target && !orders.list.length && !orders.planning &&
      this.game.mode.kind !== 'move' && this.signature === 'idle') return;
    const signature = orders.revision + '/' + orders.formation + '/' + orders.autonomy.protection.mode + '/' + ids.join(',');
    if (signature !== this.signature) {
      this.signature = signature;
      this.refresh(orders);
      this.slotKey = '';
    }
    const preview = this.target || this.game.mode.kind === 'move' || (orders.planning && this.game.mode.kind === 'none');
    if ((!preview || !this.cursor || !ids.length) && !this.target && !el('hint').hidden) el('hint').hidden = true;
    if (!this.panel.hidden && (performance.now() - this.lastDraw >= 50)) {
      const selected = this.game.selectedUnits();
      const link = commandLink(sim.state.units, selected);
      const pending = orders.list.find(o => o.readyAt !== undefined && o.command.unitIds.some(id => ids.includes(id)));
      const time = pending?.readyAt === undefined ? link.delay : Math.max(0, pending.readyAt - sim.state.ticks);
      const status = !orders.advanced ? 'Instant orders. Enable for communication delays and leadership bonuses.'
        : (selected.length ? link.label + ' · ' + (time / CONFIG.tickRate).toFixed(1) + 's' + (pending ? ' left' : ' delay')
          + ' · ' + link.covered + '/' + selected.length + ' in range' : 'Select a squad') + ' · Radio ' + (link.radio ? 'available' : 'offline');
      if (el('link').textContent !== status) el('link').textContent = status;
      const leaders = [];
      for (const [n, group] of orders.groups) {
        const lead = actingLeader(sim.state.units.filter(u => group.includes(u.id)));
        if (lead) leaders.push('Group ' + n + ' · ' + lead.role + ' #' + lead.id);
      }
      if (el('leaders').textContent !== leaders.join(' / ')) el('leaders').textContent = leaders.join(' / ');
    }
    const show = !!preview || !this.panel.hidden || orders.list.length > 0;
    if (!show) { this.signature = 'idle'; if (!this.layer.hidden) this.layer.hidden = true; return; }
    const now = performance.now();
    if (now - this.lastDraw < 50) return;
    this.lastDraw = now;
    this.draw(orders, !!preview);
  }

  private draw(orders: FieldOrders, preview: boolean): void {
    const sim = this.game.tacticalSim!;
    const rect = this.layer.parentElement!.getBoundingClientRect();
    const point = (p: Vec2) => {
      const v = this.project(p);
      return v && { x: Math.round(v.x - rect.left), y: Math.round(v.y - rect.top) };
    };
    let svg = '';
    const ends = new Map<number, Vec2>();
    const selected = this.game.selectionIds;
    const marker = (p: Vec2, label: string, color: string) => {
      svg += `<circle cx="${p.x}" cy="${p.y}" r="10" fill="#17231f" stroke="${color}" stroke-width="2"/><text x="${p.x}" y="${p.y + 4}" text-anchor="middle" fill="${color}">${label}</text>`;
    };
    orders.list.forEach(({ command: cmd }, i) => {
      if (cmd.type !== 'moveGroup') return;
      const end = point(cmd.pos);
      if (!end) return;
      const color = cmd.unitIds.some(id => selected.includes(id)) ? '#ffce67' : '#d5ecf4';
      const id = cmd.unitIds[0]!;
      const leader = sim.state.units.find(u => u.id === id);
      const origin = ends.get(id) ?? (orders.list[i]!.wait ? leader?.moveGoal : null) ?? leader?.pos;
      const start = origin && point(origin);
      if (start) svg += `<path d="M${start.x} ${start.y} L${end.x} ${end.y}" stroke="${color}" stroke-dasharray="5 3" stroke-width="2"/>`;
      for (const member of cmd.unitIds) ends.set(member, cmd.pos);
      marker(end, String(i + 1), color);
    });
    for (const pos of new Set(selected.map(id => orders.fallback.get(id)))) {
      const p = pos && point(pos);
      if (p) marker(p, 'F', '#8cebc3');
    }
    if (preview && this.cursor) {
      const edit = typeof this.target === 'object' ? this.target?.command : undefined;
      const ids = edit?.unitIds ?? selected;
      const shape = edit?.type === 'moveGroup' ? edit.formation ?? 'compact' : orders.formation;
      const key = ids.join(',') + shape + Math.round(this.cursor.x / 5) + '/' + Math.round(this.cursor.y / 5);
      if (ids.length && key !== this.slotKey) {
        const lead = sim.state.units.find(u => u.id === ids[0]);
        if (lead && this.target !== 'set') {
          el('hint').hidden = false;
          el('hint').textContent = sim.travelEstimate(lead, this.cursor);
        }
        this.slots = sim.previewFormation(ids, this.cursor, shape);
        this.slotKey = key;
      }
      if (ids.length) for (const slot of this.slots) {
        const p = point(slot);
        if (p) svg += `<circle cx="${p.x}" cy="${p.y}" r="5" stroke="#19251d" stroke-width="2" fill="#9df6c4"/>`;
      }
      if (ids.length && !this.slots.length) {
        const p = point(this.cursor);
        if (p) marker(p, '×', '#ff927e');
      }
    }
    this.layer.hidden = !svg;
    if (svg) this.layer.innerHTML = '<svg width="100%" height="100%">' + svg + '</svg>';
  }

  destroy(): void { this.abort.abort(); }
}
