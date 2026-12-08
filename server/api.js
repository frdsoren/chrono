import { Router } from 'express';
import * as anilist from './sources/anilist.js';
import * as tvmaze from './sources/tvmaze.js';
import * as wiki from './sources/wikipedia.js';
import * as netflix from './sources/netflix.js';
import { cached, cacheInfo, TTL } from './cache.js';
import { UpstreamError, USER_AGENT, inBackground } from './http.js';
import { justwatchUrl } from './normalize.js';

export const VERSION = '1.0.0';
const COUNTRIES = new Set(['FR', 'BE', 'CH', 'CA']);
const DEFAULT_COUNTRY = COUNTRIES.has(process.env.CHRONO_COUNTRY) ? process.env.CHRONO_COUNTRY : 'FR';
const DEFAULT_TZ = process.env.CHRONO_DEFAULT_TZ || 'Europe/Paris';

export const router = Router();

const wrap = (fn) => (req, res) =>
  fn(req, res).catch((err) => {
    const upstream = err instanceof UpstreamError;
    console.error(`[api] ${req.method} ${req.originalUrl} : ${err.message}`);
    res.status(upstream ? 502 : 500).json({
      error: upstream ? `La source ${label(err.source)} ne répond pas pour le moment. Réessaie dans quelques minutes.` : 'Erreur interne du serveur.',
    });
  });

const label = (s) => ({ anilist: 'AniList', tvmaze: 'TVmaze', wikipedia: 'Wikipédia', netflix: 'Netflix' })[s] || s;

/** Récupère un résultat sans faire échouer l'ensemble. */
async function soft(promise, warnings, source) {
  try {
    return await promise;
  } catch (err) {
    warnings.push(`${label(source)} indisponible`);
    console.warn(`[api] ${source} : ${err.message}`);
    return null;
  }
}

/** Ajoute le résumé en français (Wikipédia) si on en trouve un. */
async function withFrench(item) {
  if (!item || item.synopsis?.lang === 'fr') return item;
  const kind = item.kind === 'anime' ? 'anime' : item.kind === 'series' ? 'series' : 'film';
  const fr = await wiki.frenchSynopsis(item.searchTitles || [item.title], kind).catch(() => null);
  return fr ? { ...item, synopsis: fr } : item;
}

const fold = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

export function relevance(item, q) {
  const needle = fold(q).trim();
  const titles = [item.title, item.altTitle, ...(item.searchTitles || [])].filter(Boolean).map(fold);
  if (titles.some((t) => t === needle)) return 0;
  if (titles.some((t) => t.startsWith(needle))) return 1;
  if (titles.some((t) => t.includes(needle))) return 2;
  return 3;
}

function parseIds(raw) {
  return String(raw || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 60)
    .map((s) => {
      const i = s.indexOf(':');
      return i > 0 ? { source: s.slice(0, i), id: s.slice(i + 1) } : null;
    })
    .filter(Boolean);
}

async function loadTitle(source, id) {
  if (source === 'anilist' && /^\d+$/.test(id)) return anilist.getTitle(id);
  if (source === 'tvmaze' && /^\d+$/.test(id)) return tvmaze.getTitle(id);
  if (source === 'wiki' && id.length < 300) return wiki.getFilm(id);
  return null;
}

// ---------- Routes ----------

router.get('/health', async (_req, res) => {
  res.json({ ok: true, name: 'Chrono', version: VERSION, uptime: Math.round(process.uptime()), cache: cacheInfo(), defaults: { country: DEFAULT_COUNTRY, tz: DEFAULT_TZ } });
});

router.get(
  '/search',
  wrap(async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 100);
    const kind = ['anime', 'series', 'film'].includes(req.query.kind) ? req.query.kind : 'all';
    if (q.length < 2) return res.json({ results: [], warnings: [] });
    const warnings = [];
    const [a, t, f] = await Promise.all([
      kind === 'all' || kind === 'anime' || kind === 'film' ? soft(anilist.search(q), warnings, 'anilist') : null,
      kind === 'all' || kind === 'series' ? soft(tvmaze.search(q), warnings, 'tvmaze') : null,
      kind === 'all' || kind === 'film' ? soft(wiki.searchFilms(q, kind === 'film' ? 6 : 3), warnings, 'wikipedia') : null,
    ]);
    let anime = a || [];
    if (kind === 'film') anime = anime.filter((x) => x.isMovie);
    let series = t || [];
    // Une série d'animation japonaise est déjà couverte par AniList.
    if (kind === 'all') series = series.filter((s) => !(s.animation && anime.length));
    const films = f || [];
    // Mélange les sources pour que la première page soit variée.
    const mixed = [];
    const lists = [anime, series, films];
    for (let i = 0; lists.some((l) => l[i]); i++) for (const l of lists) if (l[i]) mixed.push(l[i]);
    // Les titres qui contiennent la recherche remontent en tête.
    const results = mixed
      .map((item, i) => ({ item, i, r: relevance(item, q) }))
      .sort((a, b) => a.r - b.r || a.i - b.i)
      .map((x) => x.item)
      .slice(0, 24);
    res.json({ results, warnings });
  }),
);

router.get(
  '/title/:source/:id',
  wrap(async (req, res) => {
    const item = await loadTitle(req.params.source, req.params.id);
    if (!item) return res.status(404).json({ error: 'Titre introuvable.' });
    res.json(await withFrench(item));
  }),
);

/** Planning entre deux horodatages en millisecondes (7 jours au maximum). */
router.get(
  '/schedule',
  wrap(async (req, res) => {
    const now = Date.now();
    let from = Number(req.query.from) || now;
    let to = Number(req.query.to) || from + 7 * 86_400_000;
    if (to - from > 8 * 86_400_000) to = from + 8 * 86_400_000;
    if (to <= from) return res.status(400).json({ error: 'Intervalle invalide.' });
    // Arrondi à l'heure pour partager le cache entre fuseaux.
    const fromH = Math.floor(from / 3_600_000) * 3600;
    const toH = Math.ceil(to / 3_600_000) * 3600;
    const warnings = [];
    const [a, t] = await Promise.all([soft(anilist.schedule(fromH * 1000, toH * 1000), warnings, 'anilist'), soft(tvmaze.schedule(fromH * 1000, toH * 1000), warnings, 'tvmaze')]);
    const items = [...(a || []), ...(t || [])].filter((x) => x.next.airingAt >= from && x.next.airingAt < to).sort((x, y) => x.next.airingAt - y.next.airingAt);
    res.json({ from, to, items, warnings });
  }),
);

/** Prochains épisodes des titres de « Ma liste ». */
router.get(
  '/schedule/mine',
  wrap(async (req, res) => {
    const ids = parseIds(req.query.ids);
    const warnings = [];
    const aniIds = ids.filter((x) => x.source === 'anilist').map((x) => x.id);
    const others = ids.filter((x) => x.source !== 'anilist');
    const [ani, rest] = await Promise.all([
      aniIds.length ? soft(anilist.getMany(aniIds), warnings, 'anilist') : [],
      Promise.all(others.map((x) => loadTitle(x.source, x.id).catch(() => null))),
    ]);
    const items = [...(ani || []), ...rest.filter(Boolean)];
    res.json({ items, warnings });
  }),
);

/** Saisons annoncées : celles de ma liste, puis suites d'animés et séries du moment. */
router.get(
  '/seasons',
  wrap(async (req, res) => {
    const ids = parseIds(req.query.ids);
    const country = COUNTRIES.has(req.query.country) ? req.query.country : DEFAULT_COUNTRY;
    const warnings = [];
    const mineIds = ids.filter((x) => x.source !== 'wiki');
    const aniIds = mineIds.filter((x) => x.source === 'anilist').map((x) => x.id);
    const tvIds = mineIds.filter((x) => x.source === 'tvmaze').map((x) => x.id);
    const [aniMine, tvMine, sequels, popularTv] = await Promise.all([
      aniIds.length ? soft(anilist.getMany(aniIds), warnings, 'anilist') : [],
      Promise.all(tvIds.map((id) => tvmaze.getTitle(id).catch(() => null))),
      soft(anilist.upcomingSequels(), warnings, 'anilist'),
      soft(popularSeriesSeasons(country), warnings, 'tvmaze'),
    ]);
    const mine = [...(aniMine || []), ...tvMine.filter(Boolean)].filter((x) => x.newSeason).map((x) => ({ ...x, mine: true }));
    const seen = new Set(mine.map((x) => x.id));
    const seenSequels = new Set(mine.map((x) => x.newSeason?.sequelId).filter(Boolean));
    const rest = [];
    for (const x of [...(popularTv || []), ...(sequels || [])]) {
      if (seen.has(x.id) || seenSequels.has(Number(x.sourceId))) continue;
      seen.add(x.id);
      rest.push(x);
    }
    // Les annonces avec une date d'abord, par ordre chronologique.
    const key = (x) => (x.newSeason?.date ? x.newSeason.date : '9999');
    rest.sort((a, b) => key(a).localeCompare(key(b)));
    res.json({ items: [...mine, ...rest].slice(0, 24), warnings });
  }),
);

/** Préchauffe les caches lents (appelé au démarrage puis régulièrement). */
export function warmup() {
  return inBackground(warmupTasks);
}

async function warmupTasks() {
  const t0 = Date.now();
  const now = Date.now();
  const tasks = [
    ['planning', () => Promise.all([anilist.schedule(now - 86_400_000, now + 8 * 86_400_000), tvmaze.schedule(now - 86_400_000, now + 8 * 86_400_000)])],
    ['tendances', async () => Promise.all((await anilist.trending()).map(withFrench))],
    ['suites', () => anilist.upcomingSequels()],
  ];
  for (const tab of ['netflix-series', 'netflix-films']) {
    tasks.push([`top ${tab}`, async () => {
      const top = await netflix.topFor(DEFAULT_COUNTRY);
      if (!top) return;
      const rows = tab === 'netflix-series' ? top.series : top.films;
      await cached(`top:${DEFAULT_COUNTRY}:${tab}:${top.week}`, TTL.top, () => Promise.all(rows.map((r) => resolveNetflixRow(r, tab))));
    }]);
  }
  tasks.push(['saisons', () => popularSeriesSeasons(DEFAULT_COUNTRY)]);
  for (const [name, fn] of tasks) {
    try {
      await fn();
    } catch (err) {
      console.warn(`[warmup] ${name} : ${err.message}`);
    }
  }
  console.log(`[warmup] caches prêts en ${Math.round((Date.now() - t0) / 1000)} s`);
}

/** Séries du Top 10 Netflix et nouvelles saisons qu'elles ont annoncées. */
function popularSeriesSeasons(country) {
  return cached(`seasons:popular-tv:${country}`, TTL.title, async () => {
    const top = await netflix.topFor(country).catch(() => null);
    if (!top) return [];
    const out = [];
    for (const row of top.series) {
      const id = await tvmaze.singleSearch(row.title).catch(() => null);
      if (!id) continue;
      const item = await tvmaze.getTitle(id).catch(() => null);
      if (item?.newSeason) out.push(item);
    }
    return out;
  });
}

router.get(
  '/top',
  wrap(async (req, res) => {
    const country = COUNTRIES.has(req.query.country) ? req.query.country : DEFAULT_COUNTRY;
    const tab = ['netflix-series', 'netflix-films', 'anime'].includes(req.query.tab) ? req.query.tab : 'netflix-series';

    if (tab === 'anime') {
      const list = await anilist.trending();
      const items = await Promise.all(list.map(withFrench));
      return res.json({ available: true, tab, label: 'Tendances AniList', items: items.map((item, i) => ({ rank: i + 1, item })) });
    }

    let top;
    try {
      top = await netflix.topFor(country);
    } catch (err) {
      console.warn(`[top] ${err.message}`);
      return res.json({ available: false, tab, items: [], error: 'Le Top 10 Netflix est indisponible pour le moment.' });
    }
    if (!top) return res.json({ available: false, tab, items: [], error: 'Pas de Top 10 Netflix pour ce pays.' });
    const rows = tab === 'netflix-series' ? top.series : top.films;
    const items = await cached(`top:${country}:${tab}:${top.week}`, TTL.top, () => Promise.all(rows.map((r) => resolveNetflixRow(r, tab))));
    res.json({ available: true, tab, country, week: top.week, label: `Top 10 Netflix · semaine du ${top.week}`, items });
  }),
);

async function resolveNetflixRow(row, tab) {
  const netflixPlatform = { name: 'Netflix', url: `https://www.netflix.com/search?q=${encodeURIComponent(row.title)}` };
  let item = null;
  if (tab === 'netflix-series') {
    const id = await tvmaze.singleSearch(row.title).catch(() => null);
    if (id) item = await tvmaze.getTitle(id).catch(() => null);
    if (item) item = await withFrench(item);
  } else {
    item = await wiki.findFilm(row.title).catch(() => null);
  }
  const kind = tab === 'netflix-series' ? 'series' : 'film';
  if (!item) {
    item = { id: null, source: 'netflix', kind, title: row.title, poster: null, color: null, status: null, synopsis: null, next: null, platforms: [], newSeason: null };
    if (kind === 'film') item.searchUrl = justwatchUrl(row.title);
  }
  item = { ...item, platforms: [netflixPlatform, ...item.platforms.filter((p) => p.name !== 'Netflix')], platformUnknown: false };
  return { rank: row.rank, item, season: netflix.seasonLabel(row.season, row.title), weeks: row.weeks };
}

// ---------- Proxy d'images ----------

const IMG_HOSTS = new Set(['s4.anilist.co', 'static.tvmaze.com', 'upload.wikimedia.org', 'img.anili.st']);

router.get('/img', async (req, res) => {
  let url;
  try {
    url = new URL(String(req.query.u || ''));
  } catch {
    return res.status(400).end();
  }
  if (url.protocol !== 'https:' || !IMG_HOSTS.has(url.hostname)) return res.status(400).end();
  try {
    const up = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(15_000) });
    const type = up.headers.get('content-type') || '';
    if (!up.ok || !type.startsWith('image/')) return res.status(up.status === 404 ? 404 : 502).end();
    res.set('Content-Type', type);
    res.set('Cache-Control', 'public, max-age=604800, immutable');
    res.send(Buffer.from(await up.arrayBuffer()));
  } catch {
    res.status(502).end();
  }
});

router.use((_req, res) => res.status(404).json({ error: 'Route inconnue.' }));
