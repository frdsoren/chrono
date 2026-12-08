// Petits utilitaires partagés.
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

/** Gabarit HTML : les valeurs sont échappées sauf si elles sont marquées raw(). */
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Raw(s);
export function html(strings, ...vals) {
  let out = strings[0];
  vals.forEach((v, i) => {
    if (Array.isArray(v)) out += v.map((x) => (x instanceof Raw ? x.s : esc(x))).join('');
    else if (v instanceof Raw) out += v.s;
    else if (v === false || v === null || v === undefined) out += '';
    else out += esc(v);
    out += strings[i + 1];
  });
  return raw(out);
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function debounce(fn, ms) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

let toastTimer;
export function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

export const KIND_LABEL = { anime: 'Animé', series: 'Série', film: 'Film' };
export function kindLabel(item) {
  if (item.kind === 'anime' && item.isMovie) return "Film d'animation";
  return KIND_LABEL[item.kind] || '';
}

/** Libellé d'épisode : « Saison 2 · Épisode 7 », « Épisodes 1 à 8 »… */
export function episodeLabel(next, { short = false } = {}) {
  if (!next) return '';
  const parts = [];
  if (next.season && next.season < 1000) parts.push(short ? `S${next.season}` : `Saison ${next.season}`);
  if (next.episode != null) {
    if (next.episodeEnd) parts.push(short ? `É${next.episode}–${next.episodeEnd}` : `Épisodes ${next.episode} à ${next.episodeEnd}`);
    else parts.push(short ? `É${next.episode}` : `Épisode ${next.episode}`);
  }
  return parts.join(short ? ' · ' : ' · ');
}

/** Couleur moyenne d'une image (servie par notre proxy, donc même origine). */
export function averageColor(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const imgEl = new Image();
    imgEl.decoding = 'async';
    imgEl.crossOrigin = 'anonymous';
    imgEl.referrerPolicy = 'no-referrer';
    imgEl.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = c.height = 16;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(imgEl, 0, 0, 16, 16);
        const d = ctx.getImageData(0, 0, 16, 16).data;
        let r = 0, g = 0, b = 0, n = 0;
        for (let i = 0; i < d.length; i += 4) {
          const max = Math.max(d[i], d[i + 1], d[i + 2]);
          const min = Math.min(d[i], d[i + 1], d[i + 2]);
          if (max < 24 || min > 235) continue; // ignore le noir et le blanc
          const w = 1 + (max - min) / 64; // favorise les couleurs saturées
          r += d[i] * w; g += d[i + 1] * w; b += d[i + 2] * w; n += w;
        }
        if (!n) return resolve(null);
        resolve(`rgb(${Math.round(r / n)}, ${Math.round(g / n)}, ${Math.round(b / n)})`);
      } catch {
        resolve(null);
      }
    };
    imgEl.onerror = () => resolve(null);
    imgEl.src = src;
  });
}
