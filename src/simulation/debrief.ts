import type { DebriefState, SectorDebrief, SimEvent, SimState, SoldierDebriefStats, Team } from './types';

function emptySector(s: SimState): SectorDebrief {
  return {
    mapNumber: s.mapNumber,
    seed: s.seed,
    ...(s.season === undefined ? {} : { season: s.season }),
    ...(s.campaignCountry === undefined ? {} : { campaignCountry: s.campaignCountry }),
    secured: false,
    waves: 0,
    enemyKills: 0,
    casualties: 0,
    breakthroughs: 0,
    score: 0,
    integrity: s.integrity,
    shotsFired: 0,
    shotsHit: 0,
    damageDealt: 0,
    suppressionApplied: 0,
    friendlyFireIncidents: 0,
    friendlyFireDamage: 0,
    ordersIssued: 0,
    pointsEarned: 0,
    pointsSpent: 0,
    fieldWorksBuilt: 0,
    fieldWorksLost: 0,
    minesDetonated: 0,
    buildingsDestroyed: 0,
    enemySmokeAssaults: 0,
    adaptations: [],
    soldiers: {},
  };
}

function cloneSector(sector: SectorDebrief): SectorDebrief {
  return structuredClone(sector);
}

export function createDebriefState(s: SimState): DebriefState {
  return {
    startScore: s.score,
    startKills: s.battleRecord.enemyKills,
    startCasualties: s.battleRecord.casualties,
    startBreakthroughs: s.battleRecord.breakthroughs,
    current: emptySector(s),
    history: [],
  };
}

export function ensureDebrief(s: SimState): DebriefState {
  return (s.debrief ??= createDebriefState(s));
}

/** Start a clean sector record while keeping the previous sectors' history. */
export function beginSectorDebrief(s: SimState, history?: SectorDebrief[]): void {
  s.debrief = {
    startScore: s.score,
    startKills: s.battleRecord.enemyKills,
    startCasualties: s.battleRecord.casualties,
    startBreakthroughs: s.battleRecord.breakthroughs,
    current: emptySector(s),
    history: history ?? s.debrief?.history ?? [],
  };
}

function soldierStats(s: SimState, id: number): SoldierDebriefStats {
  const soldiers = ensureDebrief(s).current.soldiers;
  return (soldiers[id] ??= { shots: 0, hits: 0, damageDealt: 0, suppression: 0 });
}

export function recordDebriefShot(s: SimState, shooterId: number, shooterTeam: Team, hit: boolean): void {
  if (shooterTeam !== 'friendly') return;
  const current = ensureDebrief(s).current;
  current.shotsFired += 1;
  if (hit) current.shotsHit += 1;
  const stats = soldierStats(s, shooterId);
  stats.shots += 1;
  if (hit) stats.hits += 1;
}

export function recordDebriefDamage(
  s: SimState,
  sourceId: number | null,
  sourceTeam: Team | undefined,
  targetTeam: Team,
  amount: number,
): void {
  if (!(amount > 0) || sourceTeam !== 'friendly') return;
  const current = ensureDebrief(s).current;
  if (targetTeam === 'enemy') {
    current.damageDealt += amount;
    if (sourceId !== null) soldierStats(s, sourceId).damageDealt += amount;
  } else if (targetTeam === 'friendly') {
    current.friendlyFireIncidents += 1;
    current.friendlyFireDamage += amount;
  }
}

export function recordDebriefSuppression(
  s: SimState,
  sourceId: number | null,
  sourceTeam: Team | undefined,
  targetTeam: Team,
  amount: number,
): void {
  if (!(amount > 0) || sourceTeam !== 'friendly' || targetTeam !== 'enemy') return;
  const current = ensureDebrief(s).current;
  current.suppressionApplied += amount;
  if (sourceId !== null) soldierStats(s, sourceId).suppression += amount;
}

export function recordDebriefOrder(s: SimState): void {
  ensureDebrief(s).current.ordersIssued += 1;
}

export function recordDebriefPoints(s: SimState, delta: number): void {
  if (delta < 0) ensureDebrief(s).current.pointsSpent += -delta;
  else if (delta > 0) ensureDebrief(s).current.pointsEarned += delta;
}

export function recordDebriefRefund(s: SimState, amount: number): void {
  if (amount <= 0) return;
  const current = ensureDebrief(s).current;
  current.pointsSpent = Math.max(0, current.pointsSpent - amount);
}

export function recordDebriefWireLost(s: SimState, count = 1): void {
  if (count > 0) ensureDebrief(s).current.fieldWorksLost += count;
}

export function recordDebriefMineDetonated(s: SimState): void {
  ensureDebrief(s).current.minesDetonated += 1;
}

/** Accumulate record-only debrief counters from the canonical simulation events. */
export function recordDebriefEvent(s: SimState, event: SimEvent): void {
  switch (event.type) {
    case 'shot':
      recordDebriefShot(s, event.shooterId, event.shooterTeam, event.hit);
      break;
    case 'waveCleared': {
      const current = ensureDebrief(s).current;
      current.waves = Math.max(current.waves, event.wave);
      break;
    }
    case 'constructionCompleted':
      ensureDebrief(s).current.fieldWorksBuilt += 1;
      break;
    case 'structureDemolished':
      ensureDebrief(s).current.fieldWorksLost += 1;
      break;
    case 'buildingDestroyed':
      ensureDebrief(s).current.buildingsDestroyed += 1;
      break;
    case 'enemySmokeAssaultDeployed':
      ensureDebrief(s).current.enemySmokeAssaults += 1;
      break;
    default:
      break;
  }
}

export function finalizeSectorDebrief(s: SimState, secured: boolean): SectorDebrief {
  const state = ensureDebrief(s);
  const current = state.current;
  current.mapNumber = s.mapNumber;
  current.seed = s.seed;
  if (s.season === undefined) delete current.season;
  else current.season = s.season;
  if (s.campaignCountry === undefined) delete current.campaignCountry;
  else current.campaignCountry = s.campaignCountry;
  current.secured = secured;
  current.enemyKills = Math.max(0, s.battleRecord.enemyKills - state.startKills);
  current.casualties = Math.max(0, s.battleRecord.casualties - state.startCasualties);
  current.breakthroughs = Math.max(0, s.battleRecord.breakthroughs - state.startBreakthroughs);
  current.score = Math.max(0, s.score - state.startScore);
  current.integrity = s.integrity;
  current.adaptations = (s.enemyAdaptation?.history ?? []).map((note) => ({ ...note }));
  return cloneSector(current);
}

export function archiveSectorDebrief(s: SimState, secured: boolean): SectorDebrief {
  const finished = finalizeSectorDebrief(s, secured);
  const state = ensureDebrief(s);
  state.history.push(finished);
  if (state.history.length > 12) state.history.splice(0, state.history.length - 12);
  return finished;
}

function hasActivity(sector: SectorDebrief): boolean {
  return sector.waves > 0 || sector.shotsFired > 0 || sector.enemyKills > 0 || sector.casualties > 0
    || sector.damageDealt > 0 || sector.ordersIssued > 0 || sector.fieldWorksBuilt > 0
    || sector.adaptations.length > 0 || sector.score > 0;
}

/**
 * Final debrief for the run: the current sector plus earlier sectors from this
 * run. When the final sector was already archived by the march north, it is
 * presented as the current debrief instead of an empty next map.
 */
export function afterActionReport(s: SimState, secured: boolean): { current: SectorDebrief; history: SectorDebrief[] } {
  const state = ensureDebrief(s);
  // The final campaign sector is finalized before the next map identity is set,
  // then the campaign ends on that map; keep that finished record intact.
  if (state.current.secured && state.current.mapNumber !== s.mapNumber) {
    return { current: cloneSector(state.current), history: state.history.map(cloneSector) };
  }
  const finished = finalizeSectorDebrief(s, secured);
  const history = state.history.map(cloneSector);
  if (!hasActivity(finished) && history.length > 0) {
    return { current: history.pop()!, history };
  }
  return { current: finished, history };
}
