import { CONFIG } from '../content/config';
import { isInfantry } from './movement';
import { COMFORT_ITEMS, type ComfortItem, type Unit } from './types';

export const COMFORT_LABELS: Record<ComfortItem, string> = {
  cigarettes: 'cigarettes',
  coffee: 'coffee',
  poncho: 'poncho',
  food: 'food',
  chocolate: 'chocolate',
};

/** Only living friendly infantry other than the supplier himself ask for comforts. */
export function canRequestComfort(unit: Unit): boolean {
  return unit.team === 'friendly' && !unit.dead && !unit.crossed && unit.health > 0
    && isInfantry(unit) && unit.role !== 'supply_officer';
}

export function needsComfort(unit: Unit): boolean {
  const tuning = CONFIG.comfortSupplies;
  return unit.morale < tuning.moraleThreshold || (unit.stamina ?? 1) < tuning.staminaThreshold;
}

/** Rotate through the five items across soldiers and cleared waves. */
export function comfortItemFor(unit: Unit, wavesCompleted: number): ComfortItem {
  return COMFORT_ITEMS[Math.abs(unit.id + wavesCompleted) % COMFORT_ITEMS.length]!;
}

export function applyComfort(unit: Unit, item: ComfortItem): { morale: number; stamina: number } {
  const effect = CONFIG.comfortSupplies.items[item];
  const moraleBefore = unit.morale;
  const staminaBefore = unit.stamina ?? 1;
  unit.morale = Math.min(100, moraleBefore + effect.morale);
  unit.stamina = Math.min(1, staminaBefore + effect.stamina);
  return { morale: unit.morale - moraleBefore, stamina: unit.stamina - staminaBefore };
}
