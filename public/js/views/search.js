// Modale « Recherche » : résultats en direct (AniList, TVmaze, Wikipédia).
import { api } from '../api.js';
import { html, raw, debounce, kindLabel } from '../util.js';
import { icon } from '../icons.js';
import { getSettings, setSettings } from '../store.js';
import { countdownInline } from '../ticker.js';
import { openModal } from '../modal.js';
import { posterImg, reg, errorBox, emptyState } from '../components.js';
import { KIND_FILTERS } from './calendar.js';

let current = null;

function info(x) {
  if (x.next?.airingAt && x.next.airingAt > Date.now()) return countdownInline(x.next.airingAt);
  if (x.newSeason) return x.newSeason.label;
  return x.status || '';
}

export function openSearch() {
  if (current) return;
  const modal = openModal({ label: 'Rechercher un titre', className: 'search', onClose: () => (current = null) });
  current = modal;
  let kind = getSettings().kind || 'all';
  let controller = null;
  const { content, titleId } = modal;
  content.innerHTML = String(html`<div class="modal-pad">
    <h2 id="${titleId}" style="margin-bottom:16px">Rechercher</h2>
    <div class="search-box">${raw(icon('search'))}
      <label for="q" class="visually-hidden">Titre d'un animé, d'une série ou d'un film</label>
      <input id="q" type="search" placeholder="Frieren, Severance, Dune…" autocomplete="off" spellcheck="false">
    </div>
    <div class="pill-group search-filters" role="group" aria-label="Type de titre">
      ${KIND_FILTERS.map((k) => html`<button type="button" class="pill" data-k="${k.id}" aria-pressed="${k.id === kind}">${k.label}</button>`)}
    </div>
    <div data-results aria-live="polite">${emptyState('Cherche un titre', 'Tape au moins 2 lettres.', 'search')}</div>
  </div>`);
  modal.dialog.removeAttribute('aria-label');
  const input = content.querySelector('#q');
  const out = content.querySelector('[data-results]');
  requestAnimationFrame(() => input.focus());

  async function run() {
    const q = input.value.trim();
    controller?.abort();
    if (q.length < 2) {
      out.innerHTML = String(emptyState('Cherche un titre', 'Tape au moins 2 lettres.', 'search'));
      return;
    }
    controller = new AbortController();
    out.innerHTML = '<div aria-busy="true">' + '<div class="skel skel-line" style="height:64px;margin:10px 0"></div>'.repeat(4) + '</div>';
    try {
      const data = await api(`/search?q=${encodeURIComponent(q)}&kind=${kind}`, { signal: controller.signal });
      if (!data.results.length) {
        out.innerHTML = String(emptyState(`Aucun résultat pour « ${q} »`, data.warnings.length ? `Certaines sources ne répondent pas : ${data.warnings.join(', ')}.` : 'Essaie un autre titre, ou le titre original.', 'search'));
        return;
      }
      out.innerHTML = String(html`<ul class="results">
        ${data.results.map((x) => {
          reg(x);
          const plats = (x.platforms || []).slice(0, 3).map((p) => p.name).join(', ');
          return html`<li class="result">
            ${posterImg(x.poster, '', '')}
            <div>
              <button type="button" class="result-title" data-open="${x.id}">${x.title}</button>
              <div class="result-meta">${[kindLabel(x), x.year, plats || (x.kind === 'film' ? 'Plateforme inconnue' : '')].filter(Boolean).join(' · ')}</div>
            </div>
            <span class="result-info">${info(x)}</span>
          </li>`;
        })}
      </ul>
      ${data.warnings.length ? html`<p class="warn">Données partielles : ${data.warnings.join(', ')}.</p>` : ''}`);
    } catch (err) {
      if (err.name === 'AbortError') return;
      out.innerHTML = String(errorBox(err.message));
    }
  }

  input.addEventListener('input', debounce(run, 300));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      run();
    }
  });
  content.addEventListener('click', (e) => {
    const k = e.target.closest('[data-k]');
    if (!k) return;
    kind = k.dataset.k;
    setSettings({ kind });
    content.querySelectorAll('[data-k]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.k === kind)));
    run();
  });
}
