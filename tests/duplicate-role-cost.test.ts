import { afterEach, describe, expect, it, vi } from 'vitest';
import { CONFIG } from '../src/content/config';
import { getContent } from '../src/content/validate';
import { friendlyRoleCount, recruitBuild, recruitRoleCost } from '../src/simulation/recruit-build';
import { Simulation } from '../src/simulation/simulation';
import { generateTerrain } from '../src/simulation/terrain';
import { RecruitmentScreen } from '../src/ui/recruitment';

const content = getContent();

function fixture() {
  const data = generateTerrain(42, false, 2);
  data.kinds.fill(0); data.terrain.blocked.fill(0); data.terrain.baseBlocked = new Uint8Array(data.terrain.blocked.length);
  data.buildings = []; data.zones = { river: null, bridges: [], rapids: [], mud: [] };
  const sim = new Simulation(42, undefined, data, false); sim.state.points = 100;
  return sim;
}

describe('duplicate-role recruit costs', () => {
  it('escalates per living duplicate up to the configured multiplier', () => {
    const base = CONFIG.costs.recruit.medic;
    const included = CONFIG.costs.duplicateRole.includedCopies;
    const cap = Math.ceil(base * CONFIG.costs.duplicateRole.maxMultiplier);
    expect(recruitRoleCost('medic', 0)).toBe(base);
    expect(recruitRoleCost('medic', included - 1)).toBe(base);
    const firstDuplicate = recruitRoleCost('medic', included);
    expect(firstDuplicate).toBeGreaterThan(base);
    expect(recruitRoleCost('medic', included + 1)).toBeGreaterThanOrEqual(firstDuplicate);
    expect(recruitRoleCost('medic', 99)).toBe(cap);
  });

  it('adds the duplicate surcharge to equipment and upgrade costs', () => {
    const existing = 4;
    const roleCost = recruitRoleCost('rifleman', existing);
    const built = recruitBuild(content, 'rifleman', { weaponId: 'm3', upgrades: { accuracy: 1 } }, existing);
    expect(built).toHaveProperty('cost', roleCost + 2 + 5);
  });

  it('charges each recruit according to the living squad and ignores casualties and crossed soldiers', () => {
    const sim = fixture();
    const included = CONFIG.costs.duplicateRole.includedCopies;
    for (let i = 0; i < included; i++) sim.spawnFriendly('medic', { x: 360 + i * 30, y: 660 });
    const escalated = recruitRoleCost('medic', friendlyRoleCount(sim.state.units, 'medic'));
    expect(escalated).toBeGreaterThan(CONFIG.costs.recruit.medic);
    sim.state.points = escalated + 2;
    expect(sim.command({ type: 'recruit', role: 'medic', pos: { x: 500, y: 660 } }).ok).toBe(true);
    expect(sim.state.points).toBe(2);

    const medics = sim.state.units.filter((unit) => unit.role === 'medic');
    const firstMedic = medics[0]!;
    firstMedic.health = 0; firstMedic.dead = true;
    expect(friendlyRoleCount(sim.state.units, 'medic')).toBe(included);
    expect(recruitRoleCost('medic', friendlyRoleCount(sim.state.units, 'medic'))).toBe(escalated);

    medics[1]!.crossed = true;
    expect(friendlyRoleCount(sim.state.units, 'medic')).toBe(included - 1);
    expect(recruitRoleCost('medic', friendlyRoleCount(sim.state.units, 'medic'))).toBe(CONFIG.costs.recruit.medic);
  });

  it('uses the same escalated price in placement validation and the recruit command', () => {
    const sim = fixture();
    const cost = recruitRoleCost('rifleman', friendlyRoleCount(sim.state.units, 'rifleman'));
    expect(cost).toBeGreaterThan(CONFIG.costs.recruit.rifleman);
    sim.state.points = cost - 1;
    const denied = sim.validatePlacement('recruit', { x: 400, y: 660 }, 'rifleman');
    expect(denied.ok).toBe(false);
    expect(denied.reason).toContain(`${cost} points`);
    const before = sim.snapshot();
    expect(sim.command({ type: 'recruit', role: 'rifleman', pos: { x: 400, y: 660 } }).ok).toBe(false);
    expect(sim.snapshot()).toEqual(before);

    sim.state.points = cost;
    expect(sim.validatePlacement('recruit', { x: 400, y: 660 }, 'rifleman').ok).toBe(true);
  });
});

describe('recruitment screen duplicate cost', () => {
  afterEach(() => document.body.replaceChildren());

  it('shows the duplicate surcharge and total price', () => {
    const screen = new RecruitmentScreen();
    const existing = CONFIG.costs.duplicateRole.includedCopies;
    const roleCost = recruitRoleCost('medic', existing);
    screen.show('medic', 100, vi.fn(), vi.fn(), existing);
    const breakdown = screen.root.querySelector('#recruit-cost-breakdown')!.textContent!;
    expect(breakdown).toContain('Duplicate role');
    expect(breakdown).toContain(`+${roleCost - CONFIG.costs.recruit.medic} pt`);
    expect(breakdown).toContain(`${roleCost} / 100 pt`);
  });
});
