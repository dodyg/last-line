import { CONFIG } from '../content/config';
import type { FriendlyRole, Unit } from '../simulation/types';

const insignia: Record<FriendlyRole, string> = {
  rifleman: 'M3 12l9-6 9 6M3 18l9-6 9 6',
  medic: 'M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z',
  supply_officer: 'M3 7l9-5 9 5v10l-9 5-9-5ZM3 7l9 5 9-5M12 12v10M8 4l9 5',
  mg: 'M5 6v12M12 6v12M19 6v12M3 12h18',
  heavy_mg: 'M3 4h18v16H3ZM8 9v6M12 9v6M16 9v6',
  at: 'M12 2l10 10-10 10L2 12ZM8 12h8',
  at_gun: 'M12 2l10 10-10 10L2 12ZM8 12h8M12 8v8M3 21h18',
  sniper: 'M2 12Q12-3 22 12Q12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  engineer: 'M3 20V5h4v4h3V5h4v4h3V5h4v15H3ZM10 20v-6h4v6',
  radio_engineer: 'M8 21l4-13 4 13M9 17h6M8 5q-3 3 0 6m8-6q3 3 0 6M5 2q-6 6 0 12M19 2q6 6 0 12',
  officer: 'M12 2l3 7h7l-6 5 2 7-6-4-6 4 2-7-6-5h7Z',
  mortarman: 'M2 17Q9-8 20 17M14 15l6 3 1-7M3 21h18',
  gun_truck: 'M2 6h12v10H2ZM14 9h4l4 5v2h-8M8 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0M20 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  jeep_transport: 'M2 10h12l2 4h4v4H2ZM5 6h8v4H5ZM7 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0M19 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  scout: 'M12 2l9 19-9-5-9 5ZM12 10v6',
  assault_infantry: 'M14 2L4 14h7l-1 8 10-13h-7Z',
  grenadier: 'M12 3v5M4 6l4 4M20 6l-4 4M18 16a6 6 0 1 1-12 0 6 6 0 1 1 12 0',
  flamethrower: 'M12 22C2 21 3 11 7 8Q7 12 10 12Q14 8 12 2C24 12 21 21 12 22Z',
};

export function roleIcon(role: FriendlyRole) {
  const ns = 'http://www.w3.org/2000/svg';
  const icon = document.createElementNS(ns, 'svg');
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('aria-hidden', 'true');
  icon.classList.add('role-icon');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', insignia[role] ?? insignia.rifleman);
  icon.append(path);
  return icon;
}

function span(className: string) {
  const el = document.createElement('span');
  el.className = className;
  return el;
}

function gauge(label: 'HP' | 'Morale') {
  const gauge = span('roster-gauge');
  const value = span('gauge-value');
  const fill = span('gauge-fill');
  gauge.append(value, fill);
  return {
    gauge,
    update(amount: number, max: number, low: boolean, critical: boolean) {
      const text = label === 'HP' ? `HP ${amount}/${max}` : `Morale ${amount}`;
      if (value.textContent !== text) {
        value.textContent = text;
        fill.style.width = `${Math.min(100, amount / max * 100)}%`;
      }
      gauge.classList.toggle('low', low);
      gauge.classList.toggle('critical', critical);
    },
  };
}

// Keep the button, focus and meter nodes stable across simulation updates.
export function createRosterCard() {
  const row = document.createElement('button');
  const name = span('roster-name');
  const detail = span('roster-detail');
  const badge = span('roster-status');
  const health = gauge('HP');
  const morale = gauge('Morale');
  row.append(name, detail, badge, health.gauge, morale.gauge);
  let role: Unit['role'] | undefined;
  let icon: SVGSVGElement | undefined;
  return Object.assign(row, {
    update(unit: Unit, fullName: string, label: string, status: string, maxHp: number) {
      if (role !== unit.role) {
        icon?.remove();
        role = unit.role;
        icon = roleIcon(role as FriendlyRole);
        row.prepend(icon);
      }
      if (name.textContent !== fullName) name.textContent = fullName;
      if (detail.textContent !== label) detail.textContent = label;
      if (badge.textContent !== status) {
        badge.textContent = status;
        badge.classList.toggle('ready', status === 'Ready');
      }
      const { shakenThreshold, rattledThreshold } = CONFIG.morale;
      health.update(Math.ceil(unit.health), maxHp, unit.health < maxHp, unit.health <= maxHp * .4);
      morale.update(Math.round(Math.max(0, Math.min(100, unit.morale))), 100,
        unit.morale <= shakenThreshold, unit.morale <= rattledThreshold);
    },
  });
}
