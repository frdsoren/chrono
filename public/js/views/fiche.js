// Modale « Fiche » d'un titre.
import { api, titlePath } from '../api.js';
import { html, raw, kindLabel, episodeLabel, averageColor, toast } from '../util.js';
import { icon } from '../icons.js';
import { inList, toggleList, wantsReminder, setRemind, getSettings, on } from '../store.js';
import { fmtWhen, fmtFuzzy, fmtDate } from '../time.js';
import { countdownBoxes } from '../ticker.js';
import { watchButtons } from '../platform.js';
import { posterImg, reg, errorBox } from '../components.js';
import { openModal, linkTitle } from '../modal.js';
import { enableReminders } from '../reminders.js';

function body(item, titleId) {
  const next = item.next;
  const isFilm = item.kind === 'film' || item.isMovie;
  const syn = item.synopsis;
  return html`
    <div class="fiche-banner" data-banner style="--fc:${item.color || 'var(--soft)'}"></div>
    <div class="fiche-top">
      ${posterImg(item.poster, `Affiche de ${item.title}`, 'poster')}
      <div class="fiche-head">
        <span class="tag">${[kindLabel(item), item.year, item.status].filter(Boolean).join(' · ')}</span>
        <h2 id="${titleId}">${item.title}</h2>
        ${item.altTitle ? html`<span class="mut">${item.altTitle}</span>` : ''}
        ${item.newSeason ? html`<span><span class="badge">${item.newSeason.label}</span></span>` : ''}
      </div>
    </div>
    <div class="fiche-body">
      <div class="fiche-block">
        <h3>Synopsis</h3>
        ${syn?.text
          ? html`<p class="syn">${syn.text}</p>
             <p class="syn-src">${syn.lang !== 'fr' ? 'Résumé en anglais · ' : ''}Source : ${syn.url ? html`<a href="${syn.url}" target="_blank" rel="noopener">${syn.source}</a>` : syn.source}</p>`
          : html`<p class="mut">Aucun résumé disponible.</p>`}
      </div>
      ${next?.airingAt
        ? html`<div class="next-block">
            <h3 style="margin:0">${isFilm && next.dateOnly ? 'Date de sortie' : 'Prochain épisode'}${episodeLabel(next) ? html` · <span class="mut">${episodeLabel(next)}</span>` : ''}</h3>
            ${countdownBoxes(next.airingAt)}
            <p class="when">${raw(icon('calendar', 'icon icon-sm'))} ${cap(fmtWhen(next.airingAt, { dateOnly: next.dateOnly }))}</p>
          </div>`
        : item.newSeason
          ? html`<div class="next-block"><h3 style="margin:0">${item.newSeason.label}</h3><p>${fmtFuzzy(item.newSeason.date) || 'Date à venir'}</p></div>`
          : item.releaseDate
            ? html`<p class="when">${raw(icon('calendar', 'icon icon-sm'))} Sorti le ${fmtDate(Date.parse(item.releaseDate + 'T12:00:00Z'), 'UTC')}</p>`
            : ''}
      <div class="fiche-block">
        <h3>Où regarder</h3>
        <div class="actions">${watchButtons(item, 4)}</div>
      </div>
      <div class="actions" data-fiche-actions>${actions(item)}</div>
      ${item.url ? html`<p class="syn-src">Plus d'infos : <a href="${item.url}" target="_blank" rel="noopener">${sourceName(item)}</a></p>` : ''}
    </div>`;
}

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const sourceName = (item) => ({ anilist: 'AniList', tvmaze: 'TVmaze', wiki: 'Wikipédia' })[item.source] || item.source;

function actions(item) {
  const onList = inList(item.id);
  const reminder = wantsReminder(item.id) && getSettings().reminders;
  const canRemind = !!item.next?.airingAt && !item.next.dateOnly;
  return html`
    <button type="button" class="btn-ghost ${onList ? 'is-on' : ''}" data-act="list" aria-pressed="${onList}">
      ${raw(icon(onList ? 'check' : 'plus', 'icon icon-sm'))} ${onList ? 'Dans ma liste' : 'Ajouter à ma liste'}</button>
    <button type="button" class="btn-ghost ${reminder ? 'is-on' : ''}" data-act="remind" aria-pressed="${reminder}" ${raw(canRemind ? '' : 'disabled title="Aucun épisode daté à venir"')}>
      ${raw(icon('bell', 'icon icon-sm'))} ${reminder ? 'Rappel activé' : 'Me rappeler 15 min avant'}</button>`;
}

function skeleton() {
  return `<div class="fiche-banner"></div><div class="fiche-top"><div class="skel poster"></div><div class="fiche-head"><div class="skel skel-line" style="width:40%"></div><div class="skel skel-title"></div></div></div>
  <div class="fiche-body"><div><div class="skel skel-line"></div><div class="skel skel-line"></div><div class="skel skel-line" style="width:70%"></div></div><div class="skel" style="height:120px;border-radius:18px"></div></div>`;
}

/** Ouvre la fiche. `hint` = ce qu'on sait déjà (plateformes du Top 10, etc.). */
export function openFiche(hint) {
  const modal = openModal({ label: hint.title, className: 'fiche' });
  const { content, titleId } = modal;
  content.innerHTML = skeleton();
  let item = hint;
  let off = () => {};

  const render = () => {
    content.innerHTML = String(body(item, titleId));
    linkTitle(modal);
    if (!item.color && item.poster) {
      averageColor(item.poster).then((c) => {
        const b = content.querySelector('[data-banner]');
        if (c && b) b.style.setProperty('--fc', c);
      });
    }
  };

  content.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    if (b.dataset.act === 'list') {
      const added = toggleList(item);
      toast(added ? 'Ajouté à ta liste' : 'Retiré de ta liste');
    } else if (b.dataset.act === 'remind') {
      const on = !(wantsReminder(item.id) && getSettings().reminders);
      if (on) {
        const ok = await enableReminders();
        if (!ok) return;
        if (!inList(item.id)) toggleList(item);
        setRemind(item.id, true);
        toast('Rappel 15 min avant activé (tant que cet onglet reste ouvert)');
      } else {
        setRemind(item.id, false);
        toast('Rappel désactivé');
      }
    }
    const holder = content.querySelector('[data-fiche-actions]');
    if (holder) {
      holder.innerHTML = String(actions(item));
      holder.querySelector(`[data-act="${b.dataset.act}"]`)?.focus();
    }
  });

  if (!item.id || item.source === 'netflix') {
    render();
    return;
  }
  api(titlePath(item))
    .then((full) => {
      // Les plateformes connues par ailleurs (Top 10 Netflix) complètent la fiche.
      const platforms = [...(full.platforms || [])];
      for (const p of hint.platforms || []) if (!platforms.some((x) => x.name === p.name)) platforms.unshift(p);
      item = { ...full, platforms, platformUnknown: platforms.length ? false : full.platformUnknown };
      reg(item);
      render();
    })
    .catch((err) => {
      content.innerHTML = `<div class="modal-pad"><h2 id="${titleId}">${hint.title ? String(html`${hint.title}`) : 'Fiche'}</h2><div style="margin-top:16px">${errorBox(err.message)}</div></div>`;
      linkTitle(modal);
    });
}
