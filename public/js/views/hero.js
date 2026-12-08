// Carte « Prochain épisode de ta liste » et bande « Ma liste ».
import { api, titlePath } from '../api.js';
import { html, raw, kindLabel, episodeLabel } from '../util.js';
import { icon } from '../icons.js';
import { getList, refreshList, on } from '../store.js';
import { fmtWhen, currentTz } from '../time.js';
import { countdownBoxes } from '../ticker.js';
import { watchButtons } from '../platform.js';
import { posterImg, reg, errorBox } from '../components.js';

const root = () => document.getElementById('hero');
const listRoot = () => document.getElementById('mylist');
let lastPick = null;
let refreshTimer;

function skeleton() {
  root().innerHTML = `<div class="card hero" aria-busy="true">
    <div class="skel poster"></div>
    <div class="hero-body"><div class="skel skel-line" style="width:30%"></div><div class="skel skel-title"></div>
    <div class="skel skel-line" style="width:80%"></div><div class="skel skel-line" style="width:70%"></div>
    <div class="countdown">${'<div class="cd-box skel" style="height:72px"></div>'.repeat(4)}</div></div></div>`;
}

/** Le prochain épisode à venir parmi une liste de titres. */
export function pickNext(items, now = Date.now()) {
  return items
    .filter((i) => i.next?.airingAt && i.next.airingAt > now - 30 * 60 * 1000)
    .sort((a, b) => a.next.airingAt - b.next.airingAt)[0] || null;
}

function renderCard(item, { suggestion = false, reason = '' } = {}) {
  reg(item);
  const next = item.next;
  const ep = episodeLabel(next);
  root().innerHTML = String(html`<article class="card hero">
    ${posterImg(item.poster, `Affiche de ${item.title}`, 'poster')}
    <div class="hero-body">
      <div class="hero-kicker">
        <span class="tag" id="hero-title">${suggestion ? 'Suggestion' : 'Prochain épisode de ta liste'}</span>
        <span class="chip">${kindLabel(item)}</span>
        ${item.newSeason ? html`<span class="badge">${item.newSeason.label}</span>` : ''}
      </div>
      ${suggestion && reason ? html`<p class="mut">${reason}</p>` : ''}
      <h2 class="hero-title">${item.title}</h2>
      ${ep || next?.episodeTitle ? html`<p class="hero-ep">${ep}${next?.episodeTitle ? html` · « ${next.episodeTitle} »` : ''}</p>` : ''}
      ${item.synopsis?.text ? html`<p class="hero-syn clamp2" data-syn>${item.synopsis.text}</p>` : html`<p class="hero-syn clamp2" data-syn></p>`}
      ${countdownBoxes(next.airingAt)}
      <p class="when">${raw(icon('calendar', 'icon icon-sm'))} <span>${capitalize(fmtWhen(next.airingAt, { dateOnly: next.dateOnly }))}</span></p>
      <div class="actions">
        ${watchButtons(item, 2)}
        <button type="button" class="btn-ghost" data-open="${item.id}">Voir la fiche</button>
      </div>
    </div>
  </article>`);
  // Résumé en français (Wikipédia) chargé ensuite, sans bloquer l'affichage.
  api(titlePath(item))
    .then((full) => {
      reg(full);
      const el = root().querySelector('[data-syn]');
      if (el && full.synopsis?.text && lastPick === item.id) el.textContent = full.synopsis.text;
    })
    .catch(() => {});
}

const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function renderEmpty(listCount) {
  root().innerHTML = String(html`<div class="card hero" style="grid-template-columns:1fr">
    <div class="empty">${raw(icon('list'))}
      <strong id="hero-title">${listCount ? 'Aucun épisode à venir dans ta liste' : 'Ta liste est vide'}</strong>
      <span>Cherche un animé, une série ou un film et clique sur « Suivre » : son prochain épisode s'affichera ici avec un compte à rebours.</span>
      <button type="button" class="btn-watch" data-action="search">${raw(icon('search', 'icon icon-sm'))} Rechercher un titre</button>
    </div></div>`);
}

async function suggestion() {
  const top = await api('/top?tab=anime');
  return pickNext(top.items.map((x) => x.item));
}

export async function loadHero() {
  const list = getList();
  renderMyList();
  if (!root().firstElementChild) skeleton();
  try {
    let pick = null;
    if (list.length) {
      const ids = list.map((x) => x.id).join(',');
      const data = await api(`/schedule/mine?ids=${encodeURIComponent(ids)}`);
      refreshList(data.items);
      pick = pickNext(data.items);
      if (!pick) pick = pickNext(getList()); // données locales si les sources sont muettes
    }
    if (pick) {
      lastPick = pick.id;
      renderCard(pick);
    } else {
      const s = await suggestion().catch(() => null);
      if (s) {
        lastPick = s.id;
        renderCard(s, { suggestion: true, reason: list.length ? "Rien d'annoncé pour ta liste : voici un épisode populaire à venir." : 'Ta liste est vide : voici un épisode populaire à venir. Clique sur « Suivre » dans la fiche pour commencer ta liste.' });
      } else renderEmpty(list.length);
    }
  } catch (err) {
    const local = pickNext(list);
    if (local) renderCard(local);
    else root().innerHTML = String(html`<div class="card hero" style="grid-template-columns:1fr"><span id="hero-title" class="tag">Prochain épisode de ta liste</span>${errorBox(err.message)}</div>`);
  }
}

function renderMyList() {
  const list = getList();
  if (!list.length) {
    listRoot().innerHTML = '';
    return;
  }
  listRoot().innerHTML = String(html`<div class="mylist" role="list" aria-label="Ma liste">
    <span class="mylist-label">Ma liste · ${list.length}</span>
    ${list.map((x) => {
      reg(x);
      return html`<button type="button" class="mini" role="listitem" data-open="${x.id}">
        ${x.poster ? html`<img src="${x.poster}" alt="" loading="lazy" crossorigin="anonymous" referrerpolicy="no-referrer">` : html`<span class="mini-ph"></span>`}<span>${x.title}</span></button>`;
    })}
  </div>`);
}

export function initHero() {
  loadHero();
  on('list', () => {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(loadHero, 400);
  });
  let tz = currentTz();
  on('settings', () => {
    // Le fuseau change l'affichage de la date.
    if (currentTz() !== tz) {
      tz = currentTz();
      loadHero();
    }
  });
  setInterval(loadHero, 10 * 60 * 1000);
}
