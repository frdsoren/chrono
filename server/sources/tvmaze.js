import { request } from '../http.js';
import { cached, TTL } from '../cache.js';
import { normalizeShow } from '../normalize.js';

const BASE = 'https://api.tvmaze.com';

// Le planning TVmaze contient beaucoup d'émissions (JT, talk-shows,
// téléréalité) : on garde la fiction et les documentaires.
const KEEP_TYPES = new Set(['Scripted', 'Animation', 'Documentary']);
const KEEP_LANG = new Set(['English', 'French']);

export function search(q) {
  return cached(`tvmaze:search:${q.toLowerCase()}`, TTL.search, async () => {
    const list = await request('tvmaze', `${BASE}/search/shows?q=${encodeURIComponent(q)}`);
    return list.slice(0, 10).map((r) => normalizeShow(r.show));
  });
}

export function getTitle(id) {
  return cached(`tvmaze:title:${id}`, TTL.title, async () => {
    const show = await request('tvmaze', `${BASE}/shows/${encodeURIComponent(id)}?embed[]=nextepisode&embed[]=seasons`, { allow404: true });
    if (!show) return null;
    let seasons = show._embedded?.seasons;
    if (!Array.isArray(seasons)) seasons = await request('tvmaze', `${BASE}/shows/${encodeURIComponent(id)}/seasons`);
    return normalizeShow(show, { seasons });
  });
}

/** Une seule série qui correspond le mieux à un titre (pour le Top 10 Netflix). */
export function singleSearch(q) {
  return cached(`tvmaze:single:${q.toLowerCase()}`, TTL.title, async () => {
    const show = await request('tvmaze', `${BASE}/singlesearch/shows?q=${encodeURIComponent(q)}`, { allow404: true });
    return show ? show.id : null;
  });
}

function scheduleDay(kind, date) {
  const url = kind === 'web' ? `${BASE}/schedule/web?date=${date}` : `${BASE}/schedule?country=${kind}&date=${date}`;
  return cached(`tvmaze:schedule:${kind}:${date}`, TTL.schedule, () => request('tvmaze', url));
}

/** Liste des dates UTC (AAAA-MM-JJ) qui couvrent l'intervalle. */
export function utcDatesBetween(fromMs, toMs) {
  const out = [];
  // TVmaze indexe par date locale du pays : on élargit d'un jour de chaque côté.
  const start = new Date(fromMs - 86_400_000);
  start.setUTCHours(0, 0, 0, 0);
  for (let t = start.getTime(); t <= toMs + 86_400_000; t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

export async function schedule(fromMs, toMs) {
  const dates = utcDatesBetween(fromMs, toMs);
  const jobs = [];
  for (const d of dates) for (const kind of ['FR', 'US', 'web']) jobs.push(scheduleDay(kind, d).then((eps) => ({ kind, eps })).catch(() => ({ kind, eps: [] })));
  const days = await Promise.all(jobs);

  // Regroupe les épisodes publiés au même moment (saison entière sur une plateforme).
  const groups = new Map();
  for (const { kind, eps } of days) {
    for (const ep of eps) {
      const show = ep.show || ep._embedded?.show;
      if (!show || !ep.airstamp) continue;
      const at = Date.parse(ep.airstamp);
      if (!(at >= fromMs && at < toMs)) continue;
      if (!KEEP_TYPES.has(show.type)) continue;
      if (kind !== 'FR' && !KEEP_LANG.has(show.language)) continue;
      if (show.type === 'Animation' && show.language === 'Japanese') continue; // couvert par AniList
      const key = `${show.id}:${at}`;
      const g = groups.get(key);
      if (g) {
        if (!g.ids.has(ep.id)) {
          g.ids.add(ep.id);
          g.eps.push(ep);
        }
      } else groups.set(key, { show, at, ids: new Set([ep.id]), eps: [ep] });
    }
  }

  const out = [];
  for (const g of groups.values()) {
    g.eps.sort((a, b) => (a.season - b.season) || ((a.number ?? 0) - (b.number ?? 0)));
    const first = g.eps[0];
    const last = g.eps[g.eps.length - 1];
    const item = normalizeShow(g.show);
    item.next = {
      season: first.season ?? null,
      episode: first.number ?? null,
      episodeEnd: g.eps.length > 1 && last.number !== first.number ? last.number : null,
      airingAt: g.at,
      episodeTitle: g.eps.length === 1 ? first.name || null : null,
    };
    item.scheduleId = `tvmaze-ep:${first.id}`;
    out.push(item);
  }
  return out;
}
