// Colonne « Saisons annoncées ».
import { api } from '../api.js';
import { html, raw, kindLabel } from '../util.js';
import { getList, getSettings, on } from '../store.js';
import { fmtFuzzy } from '../time.js';
import { platformChips } from '../platform.js';
import { posterImg, reg, errorBox, emptyState } from '../components.js';

const root = () => document.getElementById('seasons');
const VISIBLE = 8;
let expanded = false;
let items = [];

function frame(body) {
  return html`<div class="section-head"><div><h2 class="section-title" id="seasons-title">Saisons annoncées</h2>
    <p class="section-sub">Ta liste d'abord, puis les suites les plus attendues.</p></div></div>
    <div class="card seasons-card" aria-live="polite">${body}</div>`;
}

function render() {
  if (!items.length) {
    root().innerHTML = String(frame(emptyState('Aucune saison annoncée', 'Les annonces de suites apparaîtront ici.', 'calendar')));
    return;
  }
  const shown = expanded ? items : items.slice(0, VISIBLE);
  root().innerHTML = String(frame(html`<ul class="season-list">
    ${shown.map((x) => {
      reg(x);
      return html`<li class="season">
        ${posterImg(x.poster, '', '')}
        <div class="season-body">
          <span class="badge">${x.newSeason.label}</span>
          <button type="button" class="season-title" data-open="${x.id}">${x.title}</button>
          <span class="season-date">${fmtFuzzy(x.newSeason.date) || 'Date à venir'}${x.mine ? ' · Dans ta liste' : ` · ${kindLabel(x)}`}</span>
          ${x.platforms?.length ? platformChips(x.platforms, 2) : ''}
        </div>
      </li>`;
    })}
  </ul>
  ${items.length > VISIBLE ? html`<button type="button" class="pill more" data-more aria-expanded="${expanded}">${expanded ? 'Voir moins' : `Voir les ${items.length - VISIBLE} autres`}</button>` : ''}`));
}

async function load() {
  if (!items.length) {
    root().innerHTML = String(frame(raw('<div class="skel skel-line" style="height:96px"></div>'.repeat(4))));
  }
  try {
    const ids = getList().filter((x) => x.source !== 'wiki').map((x) => x.id).join(',');
    const country = getSettings().country || 'FR';
    const data = await api(`/seasons?country=${country}&ids=${encodeURIComponent(ids)}`);
    items = data.items;
    render();
  } catch (err) {
    root().innerHTML = String(frame(errorBox(err.message)));
  }
}

export function initSeasons() {
  root().addEventListener('click', (e) => {
    if (e.target.closest('[data-more]')) {
      expanded = !expanded;
      render();
      root().querySelector('[data-more]')?.focus();
    }
  });
  let t;
  on('list', () => {
    clearTimeout(t);
    t = setTimeout(load, 600);
  });
  let country = getSettings().country;
  on('settings', (s) => {
    if (s.country !== country) {
      country = s.country;
      load();
    }
  });
  load();
}
