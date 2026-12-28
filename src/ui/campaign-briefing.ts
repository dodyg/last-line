import { CAMPAIGNS } from '../content/campaigns';
import { campaignChapter, dispatchHandover, STORY_NOTE, type FieldDispatch } from '../content/campaign-story';
import { campaignGoal } from '../content/operations';

/** Shared by the deployment/pause dossier and the arrival supply screen. */
export function renderCampaignBriefing(dispatch: FieldDispatch): HTMLElement {
  const { story, chapter, index, next, nextAt } = campaignChapter(dispatch.country, dispatch.mapsCleared, campaignGoal(dispatch));
  const section = document.createElement('section');
  section.className = 'campaign-briefing';
  section.setAttribute('aria-label', 'Campaign field briefing');
  const add = (tag: string, text: string, className = '') => {
    const el = document.createElement(tag);
    el.textContent = text;
    el.className = className;
    section.append(el);
    return el;
  };
  const icon = (paths: string): SVGSVGElement => {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('briefing-icon');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', paths);
    svg.append(path);
    return svg;
  };
  const addHeading = (text: string, paths: string): void => {
    const heading = document.createElement('h4');
    heading.append(icon(paths), document.createTextNode(text));
    section.append(heading);
  };
  add('p', `${CAMPAIGNS[dispatch.country].name} · ${chapter.period} · Chapter ${index + 1}/${story.chapters.length}`, 'dispatch-kicker');
  add('h3', chapter.title);
  add('p', chapter.context);
  add('p', `Map ${dispatch.mapNumber} · ${dispatch.sector}`, 'dispatch-location');
  add('p', dispatchHandover(dispatch));
  addHeading('Your orders', 'M5 21V3m0 1h11l-2.5 4L16 12H5');
  add('p', dispatch.objective ?? chapter.orders);
  add('p', 'Complete this sector’s orders, then march every survivor through the north exit. Fortifications stay behind.', 'subtle');
  add('p', `${dispatch.mapsCleared}/${campaignGoal(dispatch)} sectors secured. ${next ? `Next: ${next.title}, after ${nextAt} secured sectors.` : 'Final chapter: complete the remaining secured sectors to finish this assignment.'}`, 'dispatch-progress');
  const ground = document.createElement('details');
  const groundSummary = document.createElement('summary');
  groundSummary.append(icon('m3 18 6-10 4 6 2-3 6 7Z'), document.createTextNode('Ground and support'));
  const groundNote = document.createElement('p');
  groundNote.className = 'subtle';
  groundNote.textContent = 'Wet mud and water hinder vehicles most; roads and bridges keep supply routes usable. Ruins provide infantry cover but slow movement. Scouts can establish observation posts in elevated buildings. Engineers repair standing structures; prepare another position before a strongpoint collapses.';
  ground.append(groundSummary, groundNote);
  section.append(ground);
  const details = document.createElement('details');
  details.className = 'briefing-sources';
  const summary = document.createElement('summary');
  summary.append(icon('M4 5c3-1 5-1 8 0 3-1 5-1 8 0v14c-3-1-5-1-8 0-3-1-5-1-8 0ZM12 5v14'), document.createTextNode('Historical source & campaign scope'));
  const note = document.createElement('p');
  note.textContent = STORY_NOTE;
  const link = document.createElement('a');
  link.textContent = chapter.source.title;
  link.href = chapter.source.url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  details.append(summary, note, link);
  section.append(details);
  return section;
}
