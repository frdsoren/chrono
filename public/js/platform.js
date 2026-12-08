import { html, raw } from './util.js';
import { icon } from './icons.js';

const COLORS = {
  Crunchyroll: '#F47521',
  ADN: '#1F8FFF',
  Netflix: '#E50914',
  'Apple TV+': '#8E8E93',
  'Prime Video': '#00A8E1',
  'Disney+': '#1B3FD1',
};
export const platformColor = (name) => COLORS[name] || '#8B93A1';

export const dot = (name) => html`<span class="dot" style="--pc:${platformColor(name)}" aria-hidden="true"></span>`;

export function platformChips(platforms = [], max = 3) {
  if (!platforms.length) return '';
  const shown = platforms.slice(0, max);
  const extra = platforms.length - shown.length;
  return html`<span class="chips">${shown.map((p) => html`<span class="chip">${dot(p.name)}${p.name}</span>`)}${extra > 0 ? html`<span class="chip">+${extra}</span>` : ''}</span>`;
}

export function watchButtons(item, max = 4) {
  const list = (item.platforms || []).filter((p) => p.url).slice(0, max);
  if (!list.length) {
    if (item.platformUnknown || item.kind === 'film') {
      return html`<p class="mut">Plateforme inconnue.</p>
        <a class="btn-ghost" href="${item.searchUrl || `https://www.justwatch.com/fr/recherche?q=${encodeURIComponent(item.title)}`}" target="_blank" rel="noopener">
          ${raw(icon('search', 'icon icon-sm'))} Chercher sur JustWatch <span class="visually-hidden">(nouvel onglet)</span></a>`;
    }
    const names = (item.platforms || []).map((p) => p.name);
    return names.length ? platformChips(item.platforms, 6) : html`<p class="mut">Aucune plateforme connue pour ce titre.</p>`;
  }
  return list.map(
    (p) => html`<a class="btn-watch" href="${p.url}" target="_blank" rel="noopener">${dot(p.name)}${p.name === 'Au cinéma' ? 'Voir les séances au cinéma' : `Regarder sur ${p.name}`}<span class="visually-hidden"> (nouvel onglet)</span></a>`,
  );
}
