import { CONFIG } from '../content/config';
import { isInfantry } from './movement';
import { COMFORT_ITEMS, type ComfortItem, type Unit, type WeatherKind } from './types';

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

export function needsPoncho(unit: Unit, weather: WeatherKind | undefined): boolean {
  return !unit.poncho && weather !== undefined && CONFIG.weatherExposure.ponchoWeather.includes(weather);
}

/** Rotate through the five items across soldiers and cleared waves. */
export function comfortItemFor(unit: Unit, wavesCompleted: number, weather?: WeatherKind): ComfortItem {
  if (needsPoncho(unit, weather)) return 'poncho';
  const choices = unit.poncho ? COMFORT_ITEMS.filter((item) => item !== 'poncho') : COMFORT_ITEMS;
  return choices[Math.abs(unit.id + wavesCompleted) % choices.length]!;
}

export function applyComfort(unit: Unit, item: ComfortItem): { morale: number; stamina: number } {
  const effect = CONFIG.comfortSupplies.items[item];
  const moraleBefore = unit.morale;
  const staminaBefore = unit.stamina ?? 1;
  unit.morale = Math.min(100, moraleBefore + effect.morale);
  unit.stamina = Math.min(1, staminaBefore + effect.stamina);
  if (item === 'poncho') unit.poncho = true;
  return { morale: unit.morale - moraleBefore, stamina: unit.stamina - staminaBefore };
}
