// Composants réutilisés par plusieurs vues.
import { html, raw, esc } from './util.js';
import { icon } from './icons.js';
import { inList, toggleList, on } from './store.js';
import { toast } from './util.js';

// Registre des titres affichés, pour retrouver un titre depuis un bouton.
const registry = new Map();
export function reg(item) {
  if (item?.id) registry.set(item.id, { ...registry.get(item.id), ...item });
  return item?.id || '';
}
export const lookup = (id) => registry.get(id);

export function posterImg(src, alt = '', cls = '') {
  if (!src) return html`<div class="${cls} poster-fallback" aria-hidden="true">${raw(icon('film'))}</div>`;
  return html`<img class="${cls}" src="${src}" alt="${alt}" loading="lazy" decoding="async" crossorigin="anonymous" referrerpolicy="no-referrer">`;
}

export function followButton(item) {
  if (!item?.id) return '';
  reg(item);
  const onList = inList(item.id);
  return html`<button type="button" class="pill btn-follow ${onList ? 'is-on' : ''}" data-follow="${item.id}" aria-pressed="${onList}">
    ${raw(icon(onList ? 'check' : 'plus', 'icon icon-sm'))}<span>${onList ? 'Suivi' : 'Suivre'}</span>
    <span class="visually-hidden"> ${item.title}</span></button>`;
}

function syncFollowButtons() {
  for (const b of document.querySelectorAll('[data-follow]')) {
    const onList = inList(b.dataset.follow);
    b.classList.toggle('is-on', onList);
    b.setAttribute('aria-pressed', String(onList));
    const label = b.querySelector('span');
    if (label) label.textContent = onList ? 'Suivi' : 'Suivre';
    const svg = b.querySelector('svg');
    if (svg) svg.outerHTML = icon(onList ? 'check' : 'plus', 'icon icon-sm');
  }
}
on('list', syncFollowButtons);

let openFiche = () => {};
export const setFicheOpener = (fn) => (openFiche = fn);

document.addEventListener('click', (e) => {
  const f = e.target.closest('[data-follow]');
  if (f) {
    e.preventDefault();
    e.stopPropagation();
    const item = lookup(f.dataset.follow);
    if (!item) return;
    const added = toggleList(item);
    toast(added ? `« ${item.title} » ajouté à ta liste` : `« ${item.title} » retiré de ta liste`);
    return;
  }
  const o = e.target.closest('[data-open]');
  if (o) {
    e.preventDefault();
    const item = lookup(o.dataset.open);
    if (item) openFiche(item);
  }
});

export const skeletonRows = (n = 5) =>
  raw(Array.from({ length: n }, () => '<div class="skel skel-line" style="height:64px;margin:10px 0"></div>').join(''));

export const errorBox = (msg) => html`<div class="error" role="alert">${raw(icon('alert', 'icon icon-sm'))} ${msg}</div>`;

export function emptyState(title, text, iconName = 'info') {
  return html`<div class="empty">${raw(icon(iconName))}<strong>${title}</strong>${text ? html`<span>${text}</span>` : ''}</div>`;
}

export { esc };
