import { CONFIG } from '../content/config';
import type { Unit } from './types';

export interface LinkStatus {
  label: string;
  delay: number;
  radio: boolean;
  covered: number;
}

export function activeOfficer(u: Unit): boolean {
  return u.team === 'friendly' && u.role === 'officer' && u.health > 0 && !u.dead && !u.crossed && !u.panicTicks && !u.pinned;
}

export function commandLink(units: readonly Unit[], receivers: readonly Unit[]): LinkStatus {
  const officers = units.filter(activeOfficer);
  const radios = units.filter(u => u.team === 'friendly' && u.role === 'radio_engineer' && !u.dead && !u.crossed && u.health > 0);
  const radio = radios.some(u => !u.pinned && !u.panicTicks);
  const covered = receivers.filter(u => officers.some(o =>
    Math.hypot(o.pos.x - u.pos.x, o.pos.y - u.pos.y) <= CONFIG.morale.officerAuraRange)).length;
  const direct = covered > 0 && covered === receivers.length;
  const disrupted = !direct && !radio && (radios.length > 0 || units.some(u => u.role === 'officer' && u.team === 'friendly' && u.pinned && !u.dead));
  const label = direct ? 'Local command' : radio ? 'Radio' : disrupted ? 'Disrupted' : 'Runner';
  let seconds = direct ? .15 : radio ? .4 : disrupted ? 1.8 : 1.15;
  const veteran = receivers.length > 0 && receivers.every(u => u.xp >= CONFIG.automaticSupport.unlockXp);
  if (veteran) seconds *= .75;
  return { label, delay: Math.max(1, Math.round(seconds * CONFIG.tickRate)), radio, covered };
}
