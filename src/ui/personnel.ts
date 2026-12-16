import { CONFIG } from '../content/config';
import { getContent } from '../content/validate';
import { availableSoldier, BOND_WAVES, canLead, CRITICAL_HEALTH, LEADER_WAVES, personality, TRAITS } from '../simulation/personnel';
import { soldierName, soldierRank } from '../simulation/soldiers';
import type { FriendlyRole, Personnel, SimState, Unit } from '../simulation/types';

function write(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

export class ServiceFile {
  private readonly root = document.querySelector<HTMLDetailsElement>('#sel-service')!;
  private readonly summary = this.root.querySelector('summary')!;
  private readonly trait = this.root.querySelector<HTMLElement>('#service-trait')!;
  private readonly waves = this.root.querySelector<HTMLElement>('#service-waves')!;
  private readonly bonds = this.root.querySelector<HTMLElement>('#service-bonds')!;
  private readonly leadership = this.root.querySelector<HTMLElement>('#service-leadership')!;
  private readonly promote = this.root.querySelector<HTMLButtonElement>('#btn-promote')!;

  constructor(onPromote: () => void) {
    this.promote.addEventListener('click', onPromote);
  }

  update(state: SimState, unit: Unit, maxHp: number): void {
    this.root.hidden = !availableSoldier(unit);
    if (this.root.hidden) return;
    const trait = personality(state.baseTerrainSeed, unit.id);
    const eligible = canLead(unit);
    const status = unit.squadLeader ? ' · Leader' : eligible ? ' · Promotion ready' : '';
    write(this.summary, `Service · ${trait}${status}`);
    if (!this.root.open) return;
    write(this.trait, TRAITS[trait]);
    const wound = unit.health <= maxHp * CRITICAL_HEALTH ? ' · Needs hospital care on departure' : '';
    write(this.waves, `Waves survived ${unit.wavesServed ?? 0}${wound}`);
    const partners = (state.personnel?.bonds ?? []).filter(pair => pair.first === unit.id || pair.second === unit.id)
      .sort((a, b) => b.waves - a.waves)
      .map(pair => {
        const id = pair.first === unit.id ? pair.second : pair.first;
        const note = pair.waves >= BOND_WAVES ? 'Bonded' : `${pair.waves}/${BOND_WAVES}`;
        return `${soldierName(state.baseTerrainSeed, id)} · ${note}`;
      });
    write(this.bonds, partners.length ? partners.join('\n') :
      `Finish ${BOND_WAVES} waves within ${CONFIG.morale.cohesionRange} px of another soldier to form a bond.`);
    write(this.leadership, eligible || unit.squadLeader ?
      `A steady squad leader helps nearby recruits recover 1 extra morale per second within ${CONFIG.morale.cohesionRange} px.` :
      `Promotion at ${CONFIG.automaticSupport.unlockXp} XP or ${LEADER_WAVES} waves.`);
    this.promote.hidden = !eligible;
  }
}

/** Render only when a menu opens, keeping personnel records out of the frame loop. */
export function personnelReport(seed: number, records?: Personnel): DocumentFragment {
  const fragment = document.createDocumentFragment();
  if (!records) return fragment;
  const content = getContent().friendly;
  function section(title: string, count: number, open = false) {
    const panel = document.createElement('details');
    panel.className = 'service-file';
    panel.open = open;
    const summary = document.createElement('summary');
    summary.textContent = `${title} · ${count}`;
    const list = document.createElement('ul');
    panel.append(summary, list);
    fragment.append(panel);
    return list;
  }
  if (records.recovering.length) {
    const list = section('Field hospital', records.recovering.length, true);
    for (const unit of records.recovering) {
      const item = document.createElement('li');
      item.textContent = `${soldierName(seed, unit.id)} · ${content[unit.role as FriendlyRole].label} · ${Math.ceil(unit.health)} HP`;
      list.append(item);
    }
    const note = document.createElement('p');
    note.textContent = 'Patients keep their roster slots and return at full health after the next secured sector.';
    list.after(note);
  }
  if (records.memorial.length) {
    const list = section('In memoriam', records.memorial.length);
    for (const entry of [...records.memorial].reverse()) {
      const item = document.createElement('li');
      const name = document.createElement('strong');
      name.textContent = `${soldierRank(entry.xp).short} ${soldierName(seed, entry.id)}${entry.squadLeader ? ' · Squad leader' : ''}`;
      const details = document.createElement('p');
      const { healthRestored, fortificationsBuilt, grenadesThrown } = entry.service;
      details.textContent = [
        content[entry.role].label, personality(seed, entry.id), `Map ${entry.map}, wave ${entry.wave}`,
        `${entry.wavesServed} waves survived`, `${entry.xp} XP`, `${entry.kills} kills`,
        healthRestored && `${Math.round(healthRestored)} HP restored`,
        fortificationsBuilt && `${fortificationsBuilt} built`, grenadesThrown && `${grenadesThrown} grenades thrown`,
      ].filter(Boolean).join(' · ');
      item.append(name, details);
      list.append(item);
    }
  }
  return fragment;
}
