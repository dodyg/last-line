import { ARMORY, canIssueWeapon } from '../content/armory';
import { CONFIG } from '../content/config';
import type { Content } from '../content/validate';
import { fireOrdersForRole, type FriendlyRole, type RecruitBuild, type Unit, type WeaponUpgradeType } from './types';

export const RECRUIT_UPGRADES: readonly WeaponUpgradeType[] = ['accuracy', 'reload', 'damage'];

type SquadUnit = Pick<Unit, 'team' | 'role' | 'health' | 'dead' | 'crossed'>;

/** Living friendlies currently in the same role; dead, crossed and enemy units do not count. */
export function friendlyRoleCount(units: readonly SquadUnit[], role: FriendlyRole): number {
  let count = 0;
  for (const unit of units) {
    if (unit.team === 'friendly' && unit.role === role && unit.health > 0 && !unit.dead && unit.crossed !== true) count++;
  }
  return count;
}

/** Recruit price before equipment and upgrades, including the duplicate-role surcharge. */
export function recruitRoleCost(role: FriendlyRole, existingSameRole = 0): number {
  const base = CONFIG.costs.recruit[role];
  const existing = Number.isFinite(existingSameRole) ? Math.max(0, Math.floor(existingSameRole)) : 0;
  const { includedCopies, perDuplicate, maxMultiplier } = CONFIG.costs.duplicateRole;
  const duplicates = Math.max(0, existing - Math.max(1, Math.floor(includedCopies)) + 1);
  return Math.ceil(base * Math.min(maxMultiplier, 1 + duplicates * perDuplicate));
}

/** Shared by the build screen and recruitment command; no mutation or randomness. */
export function recruitBuild(content: Content, role: FriendlyRole, raw: RecruitBuild = {}, existingSameRole = 0):
  { build: RecruitBuild; cost: number } | { error: string } {
  const def = content.friendly[role];
  if (!def || !raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: 'Invalid recruit build.' };
  const weaponId = raw.weaponId ?? def.weapon ?? undefined;
  let cost = recruitRoleCost(role, existingSameRole);
  if (raw.weaponId !== undefined && (typeof raw.weaponId !== 'string' || !content.weapons[raw.weaponId]
    || raw.weaponId !== def.weapon && !canIssueWeapon({ team: 'friendly', role }, raw.weaponId))) return { error: 'This role cannot carry that weapon.' };
  if (weaponId !== def.weapon && weaponId !== undefined) cost += ARMORY.find((issue) => issue.id === weaponId)!.cost;
  if (raw.upgrades !== undefined && (!raw.upgrades || typeof raw.upgrades !== 'object' || Array.isArray(raw.upgrades))) return { error: 'Invalid starting upgrades.' };
  const upgrades = { accuracy: 0, reload: 0, damage: 0 };
  for (const key of RECRUIT_UPGRADES) {
    const level = raw.upgrades?.[key] === undefined ? 0 : raw.upgrades[key]!;
    if (!Number.isInteger(level) || level < 0 || level > CONFIG.weaponUpgrades.maxLevel || !weaponId && level > 0) return { error: 'Invalid starting upgrade level for this role.' };
    upgrades[key] = level;
    cost += CONFIG.weaponUpgrades.costs[key].slice(0, level).reduce((sum, price) => sum + price, 0);
  }
  const vehicle = ['gun_truck', 'vehicle', 'jeep_transport', 'troop_transport'].includes(role);
  const stance = raw.stance === undefined ? 'standing' : raw.stance;
  if (!['standing', 'crouching', 'prone'].includes(stance) || vehicle && stance !== 'standing') return { error: 'Invalid posture for this role.' };
  const fireOrder = raw.fireOrder === undefined ? (role === 'at_gun' || role === 'at' ? 'antiArmor' : 'auto') : raw.fireOrder;
  if (!fireOrdersForRole(role).includes(fireOrder)) return { error: 'Invalid fire order for this role.' };
  return { build: { weaponId, upgrades, stance, fireOrder }, cost };
}
