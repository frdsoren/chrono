// Met à jour chaque seconde tous les comptes à rebours de la page.
import { countdownParts, countdownShort } from './time.js';
import { html } from './util.js';

const LABELS = { d: 'jours', h: 'heures', m: 'minutes', s: 'secondes' };
const pad = (n) => String(n).padStart(2, '0');

/** Compte à rebours en cases (jours, heures, minutes, secondes). */
export function countdownBoxes(target) {
  const c = countdownParts(target);
  if (c.done) return html`<div class="cd-done" data-countdown="${target}" data-cd="boxes">Disponible maintenant</div>`;
  return html`<div class="countdown" data-countdown="${target}" data-cd="boxes" role="timer" aria-label="${countdownShort(target)}">
    ${['d', 'h', 'm', 's'].map((u) => html`<div class="cd-box" aria-hidden="true"><span class="cd-num" data-u="${u}">${u === 'd' ? c[u] : pad(c[u])}</span><span class="cd-lab">${LABELS[u]}</span></div>`)}
  </div>`;
}

export const countdownInline = (target) => html`<span data-countdown="${target}" data-cd="inline">${countdownShort(target)}</span>`;

function tick() {
  const now = Date.now();
  for (const el of document.querySelectorAll('[data-countdown]')) {
    const target = Number(el.dataset.countdown);
    if (el.dataset.cd === 'inline') {
      const t = countdownShort(target, now);
      if (el.textContent !== t) el.textContent = t;
      continue;
    }
    const c = countdownParts(target, now);
    if (c.done) {
      if (!el.classList.contains('cd-done')) {
        el.className = 'cd-done';
        el.removeAttribute('role');
        el.textContent = 'Disponible maintenant';
      }
      continue;
    }
    for (const n of el.querySelectorAll('.cd-num')) {
      const u = n.dataset.u;
      const v = u === 'd' ? String(c[u]) : pad(c[u]);
      if (n.textContent !== v) n.textContent = v;
    }
    // Libellé accessible mis à jour à la minute seulement, pour ne pas saturer les lecteurs d'écran.
    if (c.s === 0) el.setAttribute('aria-label', countdownShort(target, now));
  }
}

let started = false;
export function startTicker() {
  if (started) return;
  started = true;
  setInterval(tick, 1000);
}
