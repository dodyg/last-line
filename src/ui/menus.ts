import { bindExtendedSettings } from './preferences';
import type { Preferences } from '../persistence';
import type { BestRecord } from '../persistence';
import { campaignGoal, type RunMode } from '../content/operations';
import { CONFIG } from '../content/config';
import { getContent } from '../content/validate';
import { soldierName, soldierRank } from '../simulation/soldiers';
import type { CampaignCountry, FriendlyRole, Unit } from '../simulation/types';
import { CAMPAIGNS, CAMPAIGN_COUNTRIES } from '../content/campaigns';
import { CAMPAIGN_STORIES, type FieldDispatch } from '../content/campaign-story';
import { renderCampaignBriefing } from './campaign-briefing';
import type { CampaignRouteOption } from './campaign-route';
import { RecruitmentScreen } from './recruitment';
import { personnelReport } from './personnel';
import type { Personnel, SectorDebrief, SimState } from '../simulation/types';

/**
 * Overlay menus: title, pause, results, help, settings, and the one-slot
 * replace confirmation. All interaction stays in the DOM layer.
 */

export interface MenusCallbacks {
  onNewGame(country: CampaignCountry, runMode: RunMode): void;
  onContinue(): void;
  onResume(): void;
  onRestart(): void;
  onQuit(): void;
  onEndless(): void;
  onCloseHelp(): void;
  onPrefsChanged(prefs: Preferences): void;
  onUnlockAudio(): void;
  onVoicePreview?(): string | Promise<string>;
  onResetCamera?(): void;
  onSectorSupply(choice: 'points' | 'medical', unitId?: number): void;
  onRouteChoice(seed: number): void;
  onMapReviewOpen(): void;
  onMapReviewGenerate(country: CampaignCountry): string;
  onMapReviewClose(): void;
  hasResumableRun(): boolean;
}

export interface RunSummary {
  campaignCountry?: CampaignCountry;
  runMode?: RunMode;
  waveGoal?: number;
  score: number;
  waves: number;
  kills: number;
  casualties: number;
  breakthroughs: number;
  seed: number;
  /** Maps the squad marched clear before the run ended. */
  mapsCleared: number;
  survivors: Unit[];
  personnel?: Personnel;
  integrity: number;
  bestScore: number;
  newBest: boolean;
  debrief?: { current: SectorDebrief; history: SectorDebrief[] };
}

interface Overlays {
  campaign: HTMLElement;
  title: HTMLElement;
  pause: HTMLElement;
  results: HTMLElement;
  help: HTMLElement;
  settings: HTMLElement;
  mapReview: HTMLElement;
  sectorSupply: HTMLElement;
  route: HTMLElement;
}

export class Menus {
  readonly recruitment = new RecruitmentScreen();
  private cb: MenusCallbacks;
  private el: Overlays;
  private pauseNote: HTMLElement;
  private btnContinue: HTMLButtonElement;
  private titleBest: HTMLElement;
  private saveStatus: HTMLElement;
  private resTitle: HTMLElement;
  private resSummary: HTMLElement;
  private btnEndless: HTMLButtonElement;
  private sectorMedicalNote: HTMLElement;
  private sectorMedicalOptions: HTMLElement;
  private replaceConfirm: HTMLElement | null = null;
  private confirmReturnFocus: HTMLElement | null = null;
  private mapReviewPreviousVisibility: Array<{ element: HTMLElement; hidden: boolean }> = [];
  private prefs: Preferences;
  private selectedCountry: CampaignCountry = 'france';

  constructor(cb: MenusCallbacks, prefs: Preferences) {
    this.cb = cb;
    this.prefs = prefs;
    this.el = {
      campaign: required('overlay-campaign'),
      title: required('overlay-title'),
      pause: required('overlay-pause'),
      results: required('overlay-results'),
      help: required('overlay-help'),
      settings: required('overlay-settings'),
      mapReview: required('overlay-map-review'),
      sectorSupply: required('overlay-sector-supply'),
      route: required('overlay-route'),
    };
    this.pauseNote = document.createElement('p');
    this.pauseNote.className = 'subtle';
    const pausePanel = this.el.pause.querySelector('.panel');
    if (pausePanel !== null) {
      const h2 = pausePanel.querySelector('h2');
      h2?.after(this.pauseNote);
    }
    this.btnContinue = required('btn-continue');
    this.titleBest = required('title-best');
    this.saveStatus = required('save-status');
    this.resTitle = required('res-title');
    this.resSummary = required('res-summary');
    this.btnEndless = required('btn-endless');
    this.sectorMedicalNote = required('sector-medical-note');
    this.sectorMedicalOptions = required('sector-medical-options');

    this.bindSettings();

    required('btn-new').addEventListener('click', () => {
      this.cb.onUnlockAudio();
      this.showCampaignChoice();
    });
    this.btnContinue.addEventListener('click', () => {
      this.cb.onUnlockAudio();
      this.cb.onContinue();
    });
    required('btn-help-title').addEventListener('click', () => this.showHelp());
    required('btn-settings-title').addEventListener('click', () => this.showSettings());
    required('btn-resume').addEventListener('click', () => this.cb.onResume());
    required('btn-restart').addEventListener('click', () => this.maybeConfirmReplace(() => this.cb.onRestart(), true));
    required('btn-settings-pause').addEventListener('click', () => this.showSettings());
    required('btn-quit').addEventListener('click', () => this.cb.onQuit());
    required('btn-endless').addEventListener('click', () => this.cb.onEndless());
    required('btn-results-new').addEventListener('click', () => this.showCampaignChoice());
    required('btn-results-menu').addEventListener('click', () => this.cb.onQuit());
    required('btn-help-close').addEventListener('click', () => this.cb.onCloseHelp());
    required('btn-settings-close').addEventListener('click', () => this.closeSettings());
    required('btn-map-review').addEventListener('click', () => this.showMapReview());
    required('btn-map-review-generate').addEventListener('click', () => this.generateReviewMap());
    required('btn-map-review-close').addEventListener('click', () => this.closeMapReview());
    const sectorPointsButton = required('btn-sector-points');
    sectorPointsButton.textContent = `Take field supplies · +${CONFIG.crossing.sectorSupplyPoints} points`;
    sectorPointsButton.addEventListener('click', () => this.cb.onSectorSupply('points'));
    this.bindCampaignChoice();
  }

  private bindCampaignChoice(): void {
    const choices = required('campaign-choices');
    for (const country of CAMPAIGN_COUNTRIES) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'campaign-choice';
      button.dataset.country = country;
      const name = document.createElement('strong');
      name.textContent = CAMPAIGNS[country].name;
      const detail = document.createElement('span');
      detail.textContent = `${CAMPAIGN_STORIES[country].title}. ${CAMPAIGNS[country].description}`;
      button.append(name, detail);
      button.addEventListener('click', () => {
        this.selectedCountry = country;
        this.reflectCampaignChoice();
      });
      choices.append(button);
    }
    required('run-mode').addEventListener('change', () => this.reflectCampaignChoice());
    required('btn-campaign-start').addEventListener('click', () => {
      const country = this.selectedCountry;
      const runMode = required<HTMLSelectElement>('run-mode').value as RunMode;
      this.maybeConfirmReplace(() => this.cb.onNewGame(country, runMode));
    });
    required('btn-campaign-back').addEventListener('click', () => { this.el.campaign.hidden = true; });
    this.el.campaign.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        this.el.campaign.hidden = true;
        event.stopPropagation();
      } else if (event.key === 'Tab') {
        const buttons = [...this.el.campaign.querySelectorAll<HTMLElement>('button, select')];
        const first = buttons[0];
        const last = buttons[buttons.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    });
    this.reflectCampaignChoice();
  }

  private reflectCampaignChoice(): void {
    for (const button of required('campaign-choices').querySelectorAll<HTMLElement>('button, select')) {
      button.setAttribute('aria-pressed', String(button.dataset.country === this.selectedCountry));
    }
    required('btn-campaign-start').textContent = `Start ${CAMPAIGNS[this.selectedCountry].name} ${required<HTMLSelectElement>('run-mode').value}`;
    let preview = this.el.campaign.querySelector<HTMLElement>('.campaign-story-preview');
    if (!preview) {
      preview = document.createElement('div');
      preview.className = 'campaign-story-preview';
      required('campaign-choices').after(preview);
    }
    const story = CAMPAIGN_STORIES[this.selectedCountry];
    const premise = document.createElement('p');
    premise.textContent = story.premise;
    const route = document.createElement('p');
    route.className = 'subtle';
    route.textContent = story.chapters.map((chapter) => `${chapter.period}: ${chapter.title}`).join(' → ');
    preview.replaceChildren(premise, route);
  }

  setCampaignDispatch(dispatch: FieldDispatch | null): void {
    for (const overlay of [this.el.pause, this.el.sectorSupply]) {
      overlay.querySelector('.campaign-briefing')?.remove();
      if (dispatch) overlay.querySelector('.panel > h2')?.after(renderCampaignBriefing(dispatch));
    }
  }

  private setResumeLabel(label: string): void {
    const button = required('btn-resume');
    const caption = button.querySelector<HTMLElement>('.pause-action-label');
    if (caption) caption.textContent = label;
    else button.textContent = label;
    button.setAttribute('aria-label', label);
    button.title = label;
  }

  showDeploymentBriefing(): void {
    this.showPause(false);
    this.el.pause.querySelector('h2')!.textContent = 'Field briefing';
    this.pauseNote.textContent = 'Read your assignment, then deploy when ready. These orders are also available whenever you pause.';
    this.setResumeLabel('Deploy squad');
    required('btn-resume').focus({ preventScroll: true });
  }

  private showCampaignChoice(): void {
    this.reflectCampaignChoice();
    // Place above whichever menu opened the chooser; replacement confirmation follows it.
    this.el.campaign.parentElement?.append(this.el.campaign);
    this.el.campaign.hidden = false;
    this.el.campaign.querySelector<HTMLButtonElement>(`[data-country="${this.selectedCountry}"]`)?.focus({ preventScroll: true });
  }

  isOnPause(): boolean {
    return !this.el.pause.hidden;
  }

  hideAll(): void {
    this.recruitment.hide();
    for (const el of Object.values(this.el)) el.hidden = true;
    this.closeReplaceConfirm();
  }

  showTitle(resume: { available: boolean; message: string | null }, best: BestRecord, saveMessage: string | null): void {
    this.hideAll();
    this.el.title.hidden = false;
    this.btnContinue.disabled = !resume.available;
    this.titleBest.textContent = best.bestScore > 0
      ? `Personal best: ${best.bestScore} - victories: ${best.victories}`
      : 'No battles fought yet.';
    const message = saveMessage ?? resume.message ?? null;
    this.saveStatus.textContent = message ?? '';
    this.saveStatus.hidden = message === null;
  }

  showPause(auto: boolean, state?: SimState): void {
    required('pause-personnel').replaceChildren(personnelReport(state?.baseTerrainSeed ?? 0, state?.personnel));
    this.el.pause.hidden = false;
    this.el.pause.querySelector('h2')!.textContent = 'Paused';
    this.setResumeLabel('Resume');
    this.pauseNote.textContent = auto
      ? 'Paused automatically: the tab lost focus or was hidden. Press Resume to continue.'
      : 'The battle is frozen. You may inspect the field; orders are rejected until you resume.';
  }

  showResults(victory: boolean, summary: RunSummary, showEndless: boolean): void {
    this.hideAll();
    this.el.results.hidden = false;
    const auth = summary.waveGoal ?? getContent().waves.length;
    this.resTitle.textContent = victory ? 'The line held!' : 'The line is broken';
    const rows: Array<[string, string]> = [
      ...(summary.campaignCountry === undefined ? [] : [['Campaign', CAMPAIGNS[summary.campaignCountry].name] as [string, string]]),
      // The wave counter restarts on every map, so the campaign figure is maps
      // marched clear; the wave figure describes the map the run ended on.
      ['Maps cleared', `${summary.mapsCleared} / ${campaignGoal(summary)}`],
      ['Waves survived', victory ? `${auth} / ${auth}` : `${Math.max(0, summary.waves - 1)} / ${auth}`],
      ['Enemies destroyed', String(summary.kills)],
      ['Soldiers lost', String(summary.casualties)],
      ['Enemy breakthroughs', String(summary.breakthroughs)],
      ['Line integrity remaining', String(summary.integrity)],
      ['Final score', String(summary.score)],
      ['Personal best', String(summary.bestScore)],
    ];
    const table = document.createElement('table');
    for (const [k, v] of rows) {
      const tr = document.createElement('tr');
      const td1 = document.createElement('td');
      td1.textContent = k;
      const td2 = document.createElement('td');
      td2.textContent = v;
      tr.append(td1, td2);
      table.append(tr);
    }
    this.resSummary.replaceChildren(table);
    if (summary.debrief) this.resSummary.append(this.debriefBlock(summary.debrief));
    if (summary.campaignCountry) {
      const epilogue = document.createElement('p');
      epilogue.className = 'campaign-epilogue';
      epilogue.textContent = victory
        ? CAMPAIGN_STORIES[summary.campaignCountry].aftermath
        : 'The detachment’s assignment ends here. This local defeat does not change the historical outcome of the wider campaign.';
      this.resSummary.prepend(epilogue);
    }
    const heading = document.createElement('h3');
    heading.textContent = `Survivors · ${summary.survivors.length}`;
    this.resSummary.append(heading);
    if (summary.survivors.length === 0) {
      const note = document.createElement('p');
      note.className = 'subtle';
      note.textContent = summary.personnel?.recovering.length ? 'No soldiers remain on the field.' : 'No soldiers survived the battle.';
      this.resSummary.append(note);
    } else {
      const report = document.createElement('table');
      report.className = 'survivor-report';
      const caption = document.createElement('caption');
      caption.textContent = 'Individual service record';
      const head = document.createElement('thead');
      const labels = document.createElement('tr');
      for (const label of ['Soldier', 'Role', 'HP', 'Marksmanship', 'Contribution']) {
        const cell = document.createElement('th');
        cell.scope = 'col';
        cell.textContent = label;
        labels.append(cell);
      }
      head.append(labels);
      const body = document.createElement('tbody');
      const content = getContent();
      for (const soldier of summary.survivors) {
        const row = document.createElement('tr');
        const rank = soldierRank(soldier.xp);
        const role = soldier.role as FriendlyRole;
        const contribution = [`${soldier.kills} kill${soldier.kills === 1 ? '' : 's'}`];
        if (soldier.squadLeader) contribution.push('Squad leader');
        if (soldier.wavesServed) contribution.push(`${soldier.wavesServed} waves survived`);
        if (role === 'medic' || soldier.service.healthRestored > 0) {
          contribution.push(`${Math.round(soldier.service.healthRestored)} HP restored`);
        }
        if (role === 'engineer' || soldier.service.fortificationsBuilt > 0) {
          const built = soldier.service.fortificationsBuilt;
          contribution.push(`${built} fortification${built === 1 ? '' : 's'} built`);
        }
        if (soldier.service.grenadesThrown > 0) {
          const thrown = soldier.service.grenadesThrown;
          contribution.push(`${thrown} grenade${thrown === 1 ? '' : 's'} thrown`);
        }
        const soldierStats = summary.debrief?.current.soldiers[soldier.id];
        const marksmanship = soldierStats && soldierStats.shots > 0
          ? `${soldierStats.shots} shots · ${soldierStats.hits} hits · ${Math.round(soldierStats.damageDealt)} dmg`
          : 'No shots fired';
        for (const value of [
          `${rank.badge} ${rank.short} ${soldierName(summary.seed, soldier.id)}`,
          content.friendly[role].label,
          `${Math.ceil(soldier.health)}/${content.friendly[role].health}`,
          marksmanship,
          contribution.join(' · '),
        ]) {
          const cell = document.createElement('td');
          cell.textContent = value;
          row.append(cell);
        }
        row.children[0]!.setAttribute('title', `${rank.name} · XP ${soldier.xp}`);
        body.append(row);
      }
      report.append(caption, head, body);
      this.resSummary.append(report);
    }
    this.resSummary.append(personnelReport(summary.seed, summary.personnel));
    if (summary.newBest) {
      const note = document.createElement('p');
      note.className = 'good';
      note.textContent = 'New personal best!';
      this.resSummary.append(note);
    }
    this.btnEndless.hidden = !showEndless;
  }

  /** Detailed engagement, Axis adaptation and earlier-sector record for the results screen. */
  private debriefBlock(debrief: { current: SectorDebrief; history: SectorDebrief[] }): HTMLElement {
    const wrapper = document.createElement('section');
    wrapper.className = 'debrief-block';
    const current = debrief.current;
    const heading = document.createElement('h3');
    heading.textContent = 'After-action debrief';
    wrapper.append(heading);
    const accuracy = current.shotsFired > 0 ? ` (${Math.round(current.shotsHit / current.shotsFired * 100)}%)` : '';
    const rows: Array<[string, string]> = [
      ['Shots fired', String(current.shotsFired)],
      ['Hits', `${current.shotsHit}${accuracy}`],
      ['Damage dealt', String(Math.round(current.damageDealt))],
      ['Suppression applied', String(Math.round(current.suppressionApplied))],
      ['Friendly-fire incidents / damage', `${current.friendlyFireIncidents} / ${Math.round(current.friendlyFireDamage)}`],
      ['Orders issued', String(current.ordersIssued)],
      ['Points earned / spent', `${current.pointsEarned} / ${current.pointsSpent}`],
      ['Field works built / lost', `${current.fieldWorksBuilt} / ${current.fieldWorksLost}`],
      ['Mines detonated', String(current.minesDetonated)],
      ['Buildings destroyed', String(current.buildingsDestroyed)],
      ['Enemy smoke assaults', String(current.enemySmokeAssaults)],
    ];
    const table = document.createElement('table');
    table.className = 'debrief-table';
    const caption = document.createElement('caption');
    caption.textContent = 'Engagement record';
    table.append(caption);
    for (const [label, value] of rows) {
      const tr = document.createElement('tr');
      const left = document.createElement('td');
      left.textContent = label;
      const right = document.createElement('td');
      right.textContent = value;
      tr.append(left, right);
      table.append(tr);
    }
    wrapper.append(table);

    const adaptHeading = document.createElement('h3');
    adaptHeading.textContent = `Axis adaptation · ${current.adaptations.length} wave${current.adaptations.length === 1 ? '' : 's'}`;
    wrapper.append(adaptHeading);
    if (current.adaptations.length === 0) {
      const note = document.createElement('p');
      note.className = 'subtle';
      note.textContent = 'No Axis scouting adjustment was recorded in this sector.';
      wrapper.append(note);
    } else {
      const list = document.createElement('ul');
      list.className = 'adaptation-report';
      for (const adaptation of current.adaptations) {
        const item = document.createElement('li');
        item.textContent = `Wave ${adaptation.wave} · ${adaptation.reason}`;
        list.append(item);
      }
      wrapper.append(list);
    }

    if (debrief.history.length > 0) {
      const historyHeading = document.createElement('h3');
      historyHeading.textContent = `Sector history · ${debrief.history.length} earlier`;
      wrapper.append(historyHeading);
      const history = document.createElement('table');
      history.className = 'sector-history';
      const historyCaption = document.createElement('caption');
      historyCaption.textContent = 'Earlier sectors in this run';
      const head = document.createElement('thead');
      const labels = document.createElement('tr');
      for (const label of ['Sector', 'Outcome', 'Waves', 'Kills', 'Losses', 'Score']) {
        const cell = document.createElement('th');
        cell.scope = 'col';
        cell.textContent = label;
        labels.append(cell);
      }
      head.append(labels);
      const body = document.createElement('tbody');
      for (const sector of [...debrief.history].reverse()) {
        const row = document.createElement('tr');
        const season = sector.season === undefined ? '' : ` · ${sector.season[0]!.toUpperCase()}${sector.season.slice(1)}`;
        for (const value of [
          `Map ${sector.mapNumber}${season}`,
          sector.secured ? 'Secured' : 'Abandoned',
          String(sector.waves),
          String(sector.enemyKills),
          String(sector.casualties),
          String(sector.score),
        ]) {
          const cell = document.createElement('td');
          cell.textContent = value;
          row.append(cell);
        }
        body.append(row);
      }
      history.append(historyCaption, head, body);
      wrapper.append(history);
    }
    return wrapper;
  }

  showSectorSupply(squad: readonly Unit[], runSeed: number, recovering: readonly Unit[] = []): void {
    this.hideAll();
    const content = getContent();
    const wounded = [...recovering, ...squad].filter((unit) =>
      unit.team === 'friendly' && !unit.dead && unit.health > 0
        && unit.health < content.friendly[unit.role as FriendlyRole].health,
    );
    this.sectorMedicalOptions.replaceChildren();
    if (wounded.length === 0) {
      this.sectorMedicalNote.textContent = 'No soldiers are wounded, so medical resupply is unavailable.';
    } else {
      this.sectorMedicalNote.textContent = `Restore up to ${CONFIG.crossing.sectorSupplyHeal} HP to one wounded soldier.`;
      for (const soldier of wounded) {
        const button = document.createElement('button');
        button.className = 'menu-button';
        button.textContent = `${soldierName(runSeed, soldier.id)} · ${Math.ceil(soldier.health)} HP`;
        if (recovering.includes(soldier)) button.textContent += ' · Return from hospital';
        button.addEventListener('click', () => this.cb.onSectorSupply('medical', soldier.id));
        this.sectorMedicalOptions.append(button);
      }
    }
    this.el.sectorSupply.hidden = false;
  }

  showRouteChoice(options: readonly CampaignRouteOption[]): void {
    this.hideAll();
    const container = required('route-options');
    container.replaceChildren();
    options.forEach((option, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'menu-button route-option';
      const title = document.createElement('strong');
      title.textContent = `Route ${index + 1} · ${option.title}`;
      const terrain = document.createElement('span');
      terrain.textContent = `Terrain: ${option.terrain}`;
      const opposition = document.createElement('span');
      opposition.textContent = `Opposition: ${option.opposition}`;
      button.append(title, terrain, opposition);
      button.addEventListener('click', () => this.cb.onRouteChoice(option.seed));
      container.append(button);
    });
    this.el.route.hidden = false;
  }

  showHelp(): void {
    this.el.help.hidden = false;
  }

  closeHelp(): void {
    this.el.help.hidden = true;
  }

  showSettings(): void {
    this.el.settings.hidden = false;
    this.el.settings.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true });
  }

  closeSettings(): void {
    this.el.settings.hidden = true;
  }

  private showMapReview(): void {
    this.cb.onMapReviewOpen();
    this.mapReviewPreviousVisibility = Object.values(this.el)
      .filter((element) => element !== this.el.mapReview)
      .map((element) => ({ element, hidden: element.hidden }));
    for (const { element } of this.mapReviewPreviousVisibility) element.hidden = true;
    this.el.mapReview.parentElement?.append(this.el.mapReview);
    this.el.mapReview.hidden = false;
    this.generateReviewMap();
    required<HTMLSelectElement>('map-review-country').focus({ preventScroll: true });
  }

  private generateReviewMap(): void {
    const country = required<HTMLSelectElement>('map-review-country').value as CampaignCountry;
    required('map-review-info').textContent = this.cb.onMapReviewGenerate(country);
  }

  private closeMapReview(): void {
    if (this.el.mapReview.hidden) return;
    this.el.mapReview.hidden = true;
    for (const { element, hidden } of this.mapReviewPreviousVisibility) element.hidden = hidden;
    this.mapReviewPreviousVisibility = [];
    this.cb.onMapReviewClose();
  }

  get settingsOpen(): boolean {
    return !this.el.settings.hidden;
  }

  /** Close help/settings panels if open; returns whether anything was closed. */
  closePanels(): boolean {
    if (this.recruitment.open) { this.recruitment.cancel(); return true; }
    let closed = false;
    if (!this.el.mapReview.hidden) {
      this.closeMapReview();
      closed = true;
    }
    else if (!this.el.help.hidden) {
      this.el.help.hidden = true;
      closed = true;
    } else if (!this.el.settings.hidden) {
      this.el.settings.hidden = true;
      closed = true;
    }
    return closed;
  }

  /** New Game replaces the single autosave slot; explain when a run is live. */
  private maybeConfirmReplace(start: () => void, restart = false): void {
    if (!restart && !this.cb.hasResumableRun()) {
      start();
      return;
    }
    this.closeReplaceConfirm();
    this.confirmReturnFocus = document.activeElement as HTMLElement | null;
    const dialog = document.createElement('div');
    dialog.className = 'overlay';
    const panel = document.createElement('div');
    panel.className = 'panel';
    const h = document.createElement('h2');
    h.id = 'replace-run-heading';
    h.textContent = restart ? 'Restart this run?' : 'Replace saved run?';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-labelledby', h.id);
    panel.setAttribute('aria-label', h.textContent);
    const p = document.createElement('p');
    p.className = 'subtle';
    p.textContent = restart ? 'Restart from the original seed with a fresh squad. Current soldiers, upgrades, and sector progress will be replaced.' : 'There is one autosave slot and it still holds a resumable run. Starting a new game overwrites it.';
    const yes = document.createElement('button');
    yes.className = 'menu-button primary';
    yes.textContent = restart ? 'Restart Run' : 'Start New Game';
    const no = document.createElement('button');
    no.className = 'menu-button';
    no.textContent = restart ? 'Keep Playing' : 'Keep Saved Run';
    yes.addEventListener('click', () => {
      this.closeReplaceConfirm();
      start();
    });
    no.addEventListener('click', () => this.closeReplaceConfirm());
    const actions = document.createElement('div');
    actions.className = 'dialog-actions';
    actions.append(yes, no);
    panel.append(h, p, actions);
    dialog.append(panel);
    document.getElementById('overlay-root')?.append(dialog);
    this.replaceConfirm = dialog;
    no.focus();
    dialog.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); this.closeReplaceConfirm(); }
      if (event.key === 'Tab') { event.preventDefault(); (document.activeElement === no ? yes : no).focus(); }
    });
  }

  private closeReplaceConfirm(): void {
    this.replaceConfirm?.remove();
    this.replaceConfirm = null;
    if (this.confirmReturnFocus?.isConnected) this.confirmReturnFocus.focus({ preventScroll: true });
    this.confirmReturnFocus = null;
  }

  private bindSettings(): void {
    const reducedNote = required('reduced-motion-note');
    const countrySelect = required<HTMLSelectElement>('map-review-country');
    for (const country of CAMPAIGN_COUNTRIES) {
      const option = document.createElement('option');
      option.value = country;
      option.textContent = CAMPAIGNS[country].name;
      countrySelect.append(option);
    }

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      reducedNote.hidden = false;
      if (!window.localStorage.getItem('lastline/prefs/v1')) {
        this.prefs = { ...this.prefs, screenShake: false, reducedMotion: true };
      }
    }

    bindExtendedSettings(this.prefs, (prefs) => {
      this.prefs = prefs;
      this.cb.onPrefsChanged(prefs);
    }, () => this.cb.onVoicePreview?.() ?? 'Voice preview unavailable.', () => this.cb.onResetCamera?.());
  }
}

function required<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (el === null) throw new Error(`Missing UI element #${id}`);
  return el as T;
}
