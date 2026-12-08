// Calendrier des sorties sur 7 jours (animés, séries) et panneau Films
// (à l'affiche en ce moment, grosses sorties à venir).
import { api } from '../api.js';
import { html, raw, kindLabel, episodeLabel } from '../util.js';
import { getSettings, setSettings, on } from '../store.js';
import { QUICK_TZ, currentTz, tzSetting, detectedTz, weekDays, fmtTime, fmtWeekdayShort, fmtDayNum, fmtDayLong, fmtDate, cityOf } from '../time.js';
import { platformChips } from '../platform.js';
import { countdownInline } from '../ticker.js';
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
const films = { data: null, loading: false, error: null, at: 0 };
const root = () => document.getElementById('calendar');
const isFilms = () => getSettings().kind === 'film';

function frame() {
  const s = getSettings();
  const current = tzSetting();
  const quick = QUICK_TZ.map((q) => (q.id === 'auto' ? { ...q, label: `Auto (${cityOf(detectedTz())})` } : q));
  if (!quick.some((q) => q.id === current)) quick.push({ id: current, label: cityOf(current) });
  const sub = isFilms()
    ? 'Films à l’affiche et grosses sorties à venir, avec leur date de sortie en France.'
    : `Heures affichées pour ${cityOf(currentTz())}${current === 'auto' ? ' (fuseau de cet appareil)' : ''}.`;
  return html`<div class="section-head">
      <div>
        <h2 class="section-title" id="cal-title">${isFilms() ? 'Sorties de films' : 'Calendrier des sorties'}</h2>
        <p class="section-sub">${sub}</p>
      </div>
    </div>
    <div class="card cal-card">
      <div class="cal-controls">
        <div class="pill-group" role="group" aria-label="Type de titre">
          ${KIND_FILTERS.map((k) => html`<button type="button" class="pill" data-kind="${k.id}" aria-pressed="${s.kind === k.id}">${k.label}</button>`)}
        </div>
        ${isFilms()
          ? ''
          : html`<div class="pill-group" role="group" aria-label="Fuseau horaire">
          ${quick.map((q) => html`<button type="button" class="pill" data-tz="${q.id}" aria-pressed="${current === q.id}">${q.label}</button>`)}
        </div>`}
      </div>
      ${isFilms()
        ? raw('<div data-films aria-live="polite"></div>')
        : raw('<div class="days" role="tablist" aria-label="Jours de la semaine" data-days></div><div data-daylist role="tabpanel" aria-live="polite"></div>')}
    </div>`;
}

// ---------- Panneau Films ----------

function filmCard(x, upcoming) {
  reg(x);
  const date = x.releaseDate ? fmtDate(Date.parse(x.releaseDate + 'T12:00:00Z'), 'UTC') : null;
  return html`<li class="film">
    ${posterImg(x.poster, '', 'film-poster')}
    <div class="film-body">
      <button type="button" class="film-title" data-open="${x.id}">${x.title}</button>
      <span class="film-date">${date ? `${upcoming ? 'Sortie le' : 'Sorti le'} ${date}` : 'Date à venir'}</span>
      ${upcoming && x.next?.airingAt ? html`<span class="film-cd">${countdownInline(x.next.airingAt)}</span>` : ''}
      ${platformChips(x.platforms, 2)}
      ${followButton(x)}
    </div>
  </li>`;
}

function renderFilms() {
  const el = root().querySelector('[data-films]');
  if (!el) return;
  if (films.loading && !films.data) {
    el.innerHTML = `<div class="film-grid">${'<div><div class="skel" style="aspect-ratio:2/3;border-radius:12px"></div><div class="skel skel-line"></div></div>'.repeat(6)}</div>`;
    return;
  }
  if (films.error && !films.data) {
    el.innerHTML = String(errorBox(films.error));
    return;
  }
  const { recent = [], upcoming = [] } = films.data || {};
  if (!recent.length && !upcoming.length) {
    el.innerHTML = String(emptyState('Aucun film pour le moment', 'Les sorties de films apparaîtront ici.', 'film'));
    return;
  }
  el.innerHTML = String(html`
    <h3 class="film-head">À l’affiche en ce moment</h3>
    ${recent.length ? html`<ul class="film-grid">${recent.map((x) => filmCard(x, false))}</ul>` : html`<p class="mut">Aucune sortie récente trouvée.</p>`}
    <h3 class="film-head">Grosses sorties à venir</h3>
    ${upcoming.length ? html`<ul class="film-grid">${upcoming.map((x) => filmCard(x, true))}</ul>` : html`<p class="mut">Aucune grosse sortie annoncée.</p>`}
    <p class="warn">Dates de sortie : Wikidata (en France quand elle est connue). « Au cinéma » quand aucun distributeur de streaming n’est indiqué.</p>`);
}

async function loadFilms() {
  if (films.loading) return;
  if (films.data && Date.now() - films.at < 30 * 60 * 1000) return renderFilms();
  films.loading = true;
  films.error = null;
  renderFilms();
  try {
    films.data = await api('/films');
    films.at = Date.now();
  } catch (err) {
    films.error = `${err.message} Les films sont calculés au démarrage du serveur : réessaie dans une minute.`;
  }
  films.loading = false;
  renderFilms();
}

// ---------- Calendrier 7 jours ----------

function itemsForDay(i) {
  const d = state.days[i];
  const kind = getSettings().kind || 'all';
  return state.items.filter((x) => x.next.airingAt >= d.start && x.next.airingAt < d.end && matchesKind(x, kind));
}

function renderDays() {
  const el = root().querySelector('[data-days]');
  if (!el) return;
  el.innerHTML = state.days
    .map((d, i) => {
      const n = state.loading ? null : itemsForDay(i).length;
      const mid = d.start + 12 * 3600e3;
      const label = i === 0 ? 'Auj.' : fmtWeekdayShort(mid, state.tz).replace('.', '');
      return String(html`<button type="button" class="day" role="tab" id="day-${i}" aria-selected="${i === state.selected}" tabindex="${i === state.selected ? 0 : -1}" data-day="${i}"
        aria-label="${fmtDayLong(mid, state.tz)}${n != null ? `, ${n} sortie${n > 1 ? 's' : ''}` : ''}">
        <span class="day-wd">${label}</span><span class="day-num">${fmtDayNum(mid, state.tz)}</span>
        <span class="day-count">${n == null ? '…' : `${n} sortie${n > 1 ? 's' : ''}`}</span></button>`);
    })
    .join('');
}

function renderList() {
  const el = root().querySelector('[data-daylist]');
  if (!el) return;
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
  const title = fmtDayLong(d.start + 12 * 3600e3, state.tz);
  if (!items.length) {
    el.innerHTML = String(emptyState(`Rien de prévu ${title}`, 'Aucune sortie trouvée pour ce jour avec ce filtre.', 'calendar'));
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

async function loadSchedule() {
  state.tz = currentTz();
  const days = weekDays(state.tz);
  const sameWeek = state.days[0]?.key === days[0].key && state.days[0]?.start === days[0].start;
  state.days = days;
  if (!sameWeek) state.loading = true;
  state.error = null;
  renderDays();
  renderList();
  try {
    const data = await api(`/schedule?from=${days[0].start}&to=${days[6].end}`);
    state.items = data.items;
    state.warnings = data.warnings || [];
  } catch (err) {
    state.error = err.message;
  }
  state.loading = false;
  renderDays();
  renderList();
}

function render() {
  root().innerHTML = String(frame());
  if (isFilms()) loadFilms();
  else if (state.items.length && state.tz === currentTz()) {
    renderDays();
    renderList();
  } else loadSchedule();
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
    root().querySelector(`[data-kind="${k.dataset.kind}"]`)?.focus();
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
  let prev = { tz: currentTz(), setting: tzSetting(), kind: getSettings().kind };
  on('settings', (s) => {
    const next = { tz: currentTz(), setting: tzSetting(), kind: s.kind };
    if (next.tz !== prev.tz || next.setting !== prev.setting || next.kind !== prev.kind) {
      const kindOnly = next.tz === prev.tz && next.setting === prev.setting;
      prev = next;
      if (kindOnly && !isFilms() && root().querySelector('[data-days]')) {
        root().querySelectorAll('[data-kind]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.kind === s.kind)));
        renderDays();
        renderList();
      } else render();
    }
  });
  render();
  // Passage à minuit, et rafraîchissement toutes les 30 minutes.
  setInterval(() => {
    if (!isFilms() && weekDays(currentTz())[0].key !== state.days[0]?.key) loadSchedule();
  }, 60 * 1000);
  setInterval(() => !isFilms() && loadSchedule(), 30 * 60 * 1000);
}
