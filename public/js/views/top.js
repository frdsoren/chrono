// « Les plus vus de la semaine » : Top 10 Netflix (séries, films) et tendances AniList.
import { api } from '../api.js';
import { html, raw, kindLabel } from '../util.js';
import { getSettings, on } from '../store.js';
import { platformChips } from '../platform.js';
import { posterImg, reg, errorBox, emptyState } from '../components.js';

const TABS = [
  { id: 'netflix-series', label: 'Netflix · Séries' },
  { id: 'netflix-films', label: 'Netflix · Films' },
  { id: 'anime', label: 'Animés' },
];
const COUNTRY_NAMES = { FR: 'France', BE: 'Belgique', CH: 'Suisse', CA: 'Canada' };

const state = { tab: 'netflix-series', netflixDown: false, req: 0 };
const root = () => document.getElementById('top');

function frame() {
  return html`<div class="section-head">
    <div><h2 class="section-title" id="top-title">Les plus vus de la semaine</h2><p class="section-sub" data-sub>&nbsp;</p></div>
    <div class="pill-group" role="tablist" aria-label="Classements">
      ${TABS.map((t) => {
        const disabled = state.netflixDown && t.id !== 'anime';
        return html`<button type="button" class="pill" role="tab" id="tab-${t.id}" data-tab="${t.id}" aria-selected="${state.tab === t.id}" aria-controls="top-panel" ${raw(disabled ? 'aria-disabled="true" title="Top 10 Netflix indisponible"' : '')}>${t.label}</button>`;
      })}
    </div>
  </div>
  <div id="top-panel" role="tabpanel" aria-labelledby="tab-${state.tab}" aria-live="polite" data-panel></div>`;
}

function skeleton() {
  return raw(`<div class="top-grid">${'<div class="card top-item"><div class="skel" style="height:40px"></div><div class="skel" style="height:104px"></div><div><div class="skel skel-line" style="width:70%"></div><div class="skel skel-line"></div><div class="skel skel-line" style="width:85%"></div></div></div>'.repeat(6)}</div>`);
}

function renderItems(data) {
  const panel = root().querySelector('[data-panel]');
  if (!data.items.length) {
    panel.innerHTML = String(emptyState('Classement vide', 'Aucune donnée pour cette semaine.'));
    return;
  }
  panel.innerHTML = String(html`<ol class="top-grid" style="list-style:none;margin:0;padding:0">
    ${data.items.map(({ rank, item, season }) => {
      if (item.id) reg(item);
      const meta = [kindLabel(item), season].filter(Boolean).join(' · ');
      return html`<li class="card top-item">
        <span class="top-rank" aria-label="Rang ${rank}">${rank}</span>
        ${posterImg(item.poster, '', '')}
        <div class="top-body">
          ${item.id
            ? html`<button type="button" class="top-title" data-open="${item.id}">${item.title}</button>`
            : html`<span class="top-title">${item.title}</span>`}
          <div class="top-meta"><span>${meta}</span>${platformChips(item.platforms, 2)}</div>
          ${item.synopsis?.text ? html`<p class="top-syn clamp2">${item.synopsis.text}</p>` : html`<p class="top-syn mut">Résumé indisponible.</p>`}
          ${item.synopsis && item.synopsis.lang !== 'fr' ? html`<span class="mut" style="font-size:12px">Résumé en anglais</span>` : ''}
        </div>
      </li>`;
    })}
  </ol>`);
}

async function load() {
  const req = ++state.req;
  root().innerHTML = String(frame());
  const panel = root().querySelector('[data-panel]');
  const sub = root().querySelector('[data-sub]');
  panel.innerHTML = String(skeleton());
  const country = getSettings().country || 'FR';
  try {
    const data = await api(`/top?tab=${state.tab}&country=${country}`);
    if (req !== state.req) return;
    if (!data.available) {
      state.netflixDown = true;
      state.tab = 'anime';
      return load();
    }
    sub.textContent = state.tab === 'anime'
      ? 'Animés les plus suivis en ce moment sur AniList.'
      : `Top 10 officiel Netflix en ${COUNTRY_NAMES[country] || country}, semaine du ${new Date(data.week + 'T12:00:00Z').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}.`;
    if (state.netflixDown && state.tab === 'anime') sub.textContent += ' Le Top 10 Netflix est indisponible pour le moment.';
    renderItems(data);
  } catch (err) {
    if (req !== state.req) return;
    panel.innerHTML = String(errorBox(err.message));
  }
}

export function initTop() {
  root().addEventListener('click', (e) => {
    const t = e.target.closest('[data-tab]');
    if (!t || t.getAttribute('aria-disabled') === 'true') return;
    if (state.tab === t.dataset.tab) return;
    state.tab = t.dataset.tab;
    load().then(() => root().querySelector(`#tab-${state.tab}`)?.focus());
  });
  root().addEventListener('keydown', (e) => {
    const t = e.target.closest('[data-tab]');
    if (!t || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const enabled = TABS.filter((x) => !(state.netflixDown && x.id !== 'anime'));
    let i = enabled.findIndex((x) => x.id === state.tab) + (e.key === 'ArrowRight' ? 1 : -1);
    i = (i + enabled.length) % enabled.length;
    state.tab = enabled[i].id;
    load().then(() => root().querySelector(`#tab-${state.tab}`)?.focus());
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
