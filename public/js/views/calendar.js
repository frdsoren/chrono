// Calendrier des sorties sur 7 jours, dans le fuseau choisi.
import { api } from '../api.js';
import { html, raw, kindLabel, episodeLabel } from '../util.js';
import { getSettings, setSettings, on } from '../store.js';
import { QUICK_TZ, currentTz, weekDays, fmtTime, fmtWeekdayShort, fmtDayNum, fmtDayLong, cityOf } from '../time.js';
import { platformChips } from '../platform.js';
import { posterImg, reg, followButton, skeletonRows, errorBox, emptyState } from '../components.js';

export const KIND_FILTERS = [
  { id: 'all', label: 'Tout' },
  { id: 'anime', label: 'Animés' },
  { id: 'series', label: 'Séries' },
  { id: 'film', label: 'Films' },
];

export function matchesKind(item, kind) {
  if (kind === 'all') return true;
  if (kind === 'film') return item.kind === 'film' || item.isMovie;
  if (kind === 'anime') return item.kind === 'anime';
  return item.kind === kind;
}

const state = { tz: null, days: [], items: [], selected: 0, loading: true, error: null, warnings: [] };
const root = () => document.getElementById('calendar');

function frame() {
  const s = getSettings();
  const tzSetting = s.tz || 'auto';
  const quick = [...QUICK_TZ];
  if (!quick.some((q) => q.id === tzSetting)) quick.push({ id: tzSetting, label: cityOf(tzSetting) });
  return html`<div class="section-head">
      <div>
        <h2 class="section-title" id="cal-title">Calendrier des sorties</h2>
        <p class="section-sub">Heures affichées pour ${cityOf(currentTz())}${tzSetting === 'auto' ? ' (détecté automatiquement)' : ''}.</p>
      </div>
    </div>
    <div class="card cal-card">
      <div class="cal-controls">
        <div class="pill-group" role="group" aria-label="Type de titre">
          ${KIND_FILTERS.map((k) => html`<button type="button" class="pill" data-kind="${k.id}" aria-pressed="${s.kind === k.id}">${k.label}</button>`)}
        </div>
        <div class="pill-group" role="group" aria-label="Fuseau horaire">
          ${quick.map((q) => html`<button type="button" class="pill" data-tz="${q.id}" aria-pressed="${tzSetting === q.id}">${q.label}</button>`)}
        </div>
      </div>
      <div class="days" role="tablist" aria-label="Jours de la semaine" data-days></div>
      <div data-daylist role="tabpanel" aria-live="polite"></div>
    </div>`;
}

function itemsForDay(i) {
  const d = state.days[i];
  const kind = getSettings().kind || 'all';
  return state.items.filter((x) => x.next.airingAt >= d.start && x.next.airingAt < d.end && matchesKind(x, kind));
}

function renderDays() {
  const el = root().querySelector('[data-days]');
  el.innerHTML = state.days
    .map((d, i) => {
      const n = state.loading ? null : itemsForDay(i).length;
      const label = i === 0 ? "Auj." : fmtWeekdayShort(d.start + 12 * 3600e3, state.tz).replace('.', '');
      return String(html`<button type="button" class="day" role="tab" id="day-${i}" aria-selected="${i === state.selected}" tabindex="${i === state.selected ? 0 : -1}" data-day="${i}"
        aria-label="${fmtDayLong(d.start + 12 * 3600e3, state.tz)}${n != null ? `, ${n} sortie${n > 1 ? 's' : ''}` : ''}">
        <span class="day-wd">${label}</span><span class="day-num">${fmtDayNum(d.start + 12 * 3600e3, state.tz)}</span>
        <span class="day-count">${n == null ? '…' : `${n} sortie${n > 1 ? 's' : ''}`}</span></button>`);
    })
    .join('');
}

function renderList() {
  const el = root().querySelector('[data-daylist]');
  el.setAttribute('aria-labelledby', `day-${state.selected}`);
  if (state.loading) {
    el.innerHTML = String(skeletonRows(5));
    return;
  }
  if (state.error) {
    el.innerHTML = String(errorBox(state.error));
    return;
  }
  const d = state.days[state.selected];
  const items = itemsForDay(state.selected);
  const kind = getSettings().kind || 'all';
  const title = fmtDayLong(d.start + 12 * 3600e3, state.tz);
  if (!items.length) {
    const msg = kind === 'film'
      ? "Les sources gratuites ne donnent pas les sorties de films au jour près, sauf pour les films d'animation. Cherche un film pour voir sa fiche."
      : 'Aucune sortie trouvée pour ce jour avec ce filtre.';
    el.innerHTML = String(emptyState(`Rien de prévu ${title}`, msg, 'calendar'));
    return;
  }
  el.innerHTML = String(html`<div class="day-head"><h3>${title.charAt(0).toUpperCase() + title.slice(1)}</h3><span class="mut">${items.length} sortie${items.length > 1 ? 's' : ''}</span></div>
    <ul class="rows">
      ${items.map((x) => {
        reg(x);
        const ep = episodeLabel(x.next, { short: true });
        return html`<li class="row">
          <span class="row-time">${fmtTime(x.next.airingAt, state.tz)}</span>
          ${posterImg(x.poster, '', 'row-thumb')}
          <div class="row-main">
            <button type="button" class="row-title" data-open="${x.id}">${x.title}</button>
            <div class="row-meta"><span>${kindLabel(x)}${ep ? ` · ${ep}` : ''}</span>${platformChips(x.platforms, 2)}</div>
          </div>
          ${followButton(x)}
        </li>`;
      })}
    </ul>
    ${state.warnings.length ? html`<p class="warn">Données partielles : ${state.warnings.join(', ')}.</p>` : ''}`);
}

async function load() {
  state.tz = currentTz();
  state.days = weekDays(state.tz);
  state.loading = true;
  state.error = null;
  root().innerHTML = String(frame());
  renderDays();
  renderList();
  try {
    const from = state.days[0].start;
    const to = state.days[6].end;
    const data = await api(`/schedule?from=${from}&to=${to}`);
    state.items = data.items;
    state.warnings = data.warnings || [];
  } catch (err) {
    state.error = err.message;
  }
  state.loading = false;
  renderDays();
  renderList();
}

function onClick(e) {
  const day = e.target.closest('[data-day]');
  if (day) {
    state.selected = Number(day.dataset.day);
    renderDays();
    renderList();
    root().querySelector(`#day-${state.selected}`)?.focus();
    return;
  }
  const k = e.target.closest('[data-kind]');
  if (k) {
    setSettings({ kind: k.dataset.kind });
    return;
  }
  const tz = e.target.closest('[data-tz]');
  if (tz) setSettings({ tz: tz.dataset.tz });
}

function onKey(e) {
  const day = e.target.closest('[data-day]');
  if (!day || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
  e.preventDefault();
  let i = state.selected;
  if (e.key === 'ArrowLeft') i = Math.max(0, i - 1);
  if (e.key === 'ArrowRight') i = Math.min(6, i + 1);
  if (e.key === 'Home') i = 0;
  if (e.key === 'End') i = 6;
  state.selected = i;
  renderDays();
  renderList();
  root().querySelector(`#day-${i}`)?.focus();
}

export function initCalendar() {
  root().addEventListener('click', onClick);
  root().addEventListener('keydown', onKey);
  let prev = { tz: currentTz(), kind: getSettings().kind };
  on('settings', (s) => {
    const tz = currentTz();
    if (tz !== prev.tz || (s.tz || 'auto') !== prev.tzSetting) {
      prev = { tz, kind: s.kind, tzSetting: s.tz || 'auto' };
      load();
    } else if (s.kind !== prev.kind) {
      prev.kind = s.kind;
      root().querySelectorAll('[data-kind]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.kind === s.kind)));
      renderDays();
      renderList();
    }
  });
  prev.tzSetting = getSettings().tz || 'auto';
  load();
  // Recharge à minuit et toutes les 30 minutes.
  setInterval(() => {
    if (weekDays(currentTz())[0].key !== state.days[0]?.key) load();
  }, 60 * 1000);
  setInterval(load, 30 * 60 * 1000);
}
