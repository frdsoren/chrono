// Normalisation : animés (AniList), séries (TVmaze) et films (Wikipédia)
// partagent la même forme côté API.

/** URL d'image (chargée directement par le navigateur depuis le CDN de la source). */
const IMG_HOSTS = new Set(['s4.anilist.co', 'static.tvmaze.com', 'upload.wikimedia.org', 'thumb.wikimedia.org', 'img.anili.st']);
export function img(url) {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && IMG_HOSTS.has(u.hostname) ? u.href : null;
  } catch {
    return null;
  }
}

export function stripHtml(html) {
  if (!html) return '';
  return String(html)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*<p>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\(Source:[^)]*\)\s*$/i, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ---------- Plateformes ----------

const PLATFORM_ALIASES = [
  [/^crunchyroll/i, 'Crunchyroll'],
  [/^(adn|animation digital network)/i, 'ADN'],
  [/^netflix/i, 'Netflix'],
  [/^(amazon )?prime video|^amazon$|^amazon video/i, 'Prime Video'],
  [/^apple tv/i, 'Apple TV+'],
  [/^disney ?(\+|plus)/i, 'Disney+'],
  [/^hulu/i, 'Hulu'],
  [/^hbo max|^max$/i, 'Max'],
  [/^paramount\+|^paramount plus/i, 'Paramount+'],
  [/^youtube/i, 'YouTube'],
  [/^hidive/i, 'HIDIVE'],
];

export function platformName(raw) {
  if (!raw) return null;
  const name = String(raw).trim();
  for (const [re, label] of PLATFORM_ALIASES) if (re.test(name)) return label;
  return name;
}

function dedupePlatforms(list) {
  const seen = new Map();
  for (const p of list) {
    if (!p?.name) continue;
    if (!seen.has(p.name)) seen.set(p.name, p);
    else if (!seen.get(p.name).url && p.url) seen.set(p.name, p);
  }
  return [...seen.values()];
}

const KEEP_LANG = new Set([null, undefined, 'French', 'English']);
const FR_FIRST = ['ADN', 'Crunchyroll', 'Netflix', 'Prime Video', 'Disney+'];

export function anilistPlatforms(externalLinks = []) {
  const list = externalLinks
    .filter((l) => l && l.type === 'STREAMING' && KEEP_LANG.has(l.language))
    .map((l) => ({ name: platformName(l.site), url: l.url }));
  const out = dedupePlatforms(list);
  out.sort((a, b) => rank(a.name) - rank(b.name));
  return out;
}
const rank = (n) => {
  const i = FR_FIRST.indexOf(n);
  return i === -1 ? 99 : i;
};

export function tvmazePlatforms(show) {
  const ch = show?.webChannel?.name || show?.network?.name;
  if (!ch) return [];
  return [{ name: platformName(ch), url: show.officialSite || show.webChannel?.officialSite || show.network?.officialSite || null }];
}

// ---------- Statuts ----------

const ANILIST_STATUS = {
  FINISHED: 'Terminé',
  RELEASING: 'En cours',
  NOT_YET_RELEASED: 'À venir',
  CANCELLED: 'Annulé',
  HIATUS: 'En pause',
};
const TVMAZE_STATUS = {
  Running: 'En cours',
  Ended: 'Terminée',
  'To Be Determined': 'En attente',
  'In Development': 'En développement',
};

// ---------- Saisons annoncées ----------

/** Numéro de saison déduit d'un titre AniList (« 2nd Season », « Season 3 »…). */
export function seasonNumberFromTitle(title = '') {
  const t = String(title);
  const m =
    t.match(/(\d+)(?:st|nd|rd|th)\s+season/i) ||
    t.match(/season\s*(\d+)/i) ||
    t.match(/saison\s*(\d+)/i) ||
    t.match(/\bs(\d+)\b/i) ||
    t.match(/(\d+)\s*期/);
  if (m) return Number(m[1]);
  return null;
}

/** Date partielle AniList → « AAAA-MM-JJ », « AAAA-MM », « AAAA » ou null. */
export function fuzzyDate(d) {
  if (!d || !d.year) return null;
  const p = (n) => String(n).padStart(2, '0');
  if (d.month && d.day) return `${d.year}-${p(d.month)}-${p(d.day)}`;
  if (d.month) return `${d.year}-${p(d.month)}`;
  return String(d.year);
}

/**
 * Nouvelle saison annoncée pour un animé : une relation SEQUEL dont le statut
 * est NOT_YET_RELEASED.
 */
export function detectAnimeNewSeason(media) {
  const edges = media?.relations?.edges || [];
  const sequel = edges.find((e) => e.relationType === 'SEQUEL' && e.node?.status === 'NOT_YET_RELEASED');
  if (!sequel) return null;
  const node = sequel.node;
  const titles = [node.title?.english, node.title?.romaji, node.title?.native].filter(Boolean);
  let n = null;
  for (const t of titles) if ((n = seasonNumberFromTitle(t))) break;
  let label;
  if (node.format === 'MOVIE') label = 'Film annoncé';
  else if (n) label = `Saison ${n} annoncée`;
  else label = 'Nouvelle saison annoncée';
  return { label, date: fuzzyDate(node.startDate), sequelId: node.id };
}

/**
 * Nouvelle saison annoncée pour une série TVmaze : une saison sans date de
 * première ou avec une date future, après la dernière saison diffusée.
 */
export function detectTvNewSeason(seasons = [], now = Date.now()) {
  const list = seasons.filter((s) => s && s.number >= 1).sort((a, b) => a.number - b.number);
  if (!list.length) return null;
  const aired = list.filter((s) => s.premiereDate && Date.parse(s.premiereDate) <= now);
  const lastAired = aired.length ? aired[aired.length - 1].number : 0;
  const upcoming = list.find((s) => s.number > lastAired && (!s.premiereDate || Date.parse(s.premiereDate) > now));
  if (!upcoming || lastAired === 0) return null;
  return { label: `Saison ${upcoming.number} annoncée`, date: upcoming.premiereDate || null };
}

// ---------- AniList ----------

function anilistTitle(t = {}) {
  return t.english || t.romaji || t.native || 'Sans titre';
}

export function normalizeAnime(m) {
  if (!m) return null;
  const nextAir = m.nextAiringEpisode;
  let next = null;
  if (nextAir?.airingAt) {
    next = { season: seasonNumberFromTitle(m.title?.english || m.title?.romaji) || null, episode: nextAir.episode, airingAt: nextAir.airingAt * 1000 };
  } else if (m.status === 'NOT_YET_RELEASED' && m.startDate?.year && m.startDate?.month && m.startDate?.day) {
    const at = Date.UTC(m.startDate.year, m.startDate.month - 1, m.startDate.day);
    if (at > Date.now()) next = { season: null, episode: m.format === 'MOVIE' ? null : 1, airingAt: at, dateOnly: true };
  }
  const desc = stripHtml(m.description);
  return {
    id: `anilist:${m.id}`,
    source: 'anilist',
    sourceId: String(m.id),
    kind: 'anime',
    isMovie: m.format === 'MOVIE',
    format: m.format || null,
    title: anilistTitle(m.title),
    altTitle: m.title?.romaji && m.title.romaji !== anilistTitle(m.title) ? m.title.romaji : null,
    searchTitles: [m.title?.english, m.title?.romaji].filter(Boolean),
    poster: img(m.coverImage?.extraLarge || m.coverImage?.large),
    banner: img(m.bannerImage),
    color: m.coverImage?.color || null,
    status: ANILIST_STATUS[m.status] || null,
    statusCode: m.status || null,
    year: m.startDate?.year || m.seasonYear || null,
    episodes: m.episodes || null,
    synopsis: desc ? { text: desc, lang: 'en', source: 'AniList' } : null,
    next,
    platforms: anilistPlatforms(m.externalLinks),
    newSeason: detectAnimeNewSeason(m),
    url: m.siteUrl || `https://anilist.co/anime/${m.id}`,
  };
}

// ---------- TVmaze ----------

export function normalizeShow(show, { seasons, nextEpisode } = {}) {
  if (!show) return null;
  const emb = show._embedded || {};
  const ne = nextEpisode || emb.nextepisode || null;
  const seas = seasons || emb.seasons || null;
  const animation = show.type === 'Animation';
  const desc = stripHtml(show.summary);
  return {
    id: `tvmaze:${show.id}`,
    source: 'tvmaze',
    sourceId: String(show.id),
    kind: 'series',
    isMovie: false,
    format: show.type || null,
    animation,
    title: show.name,
    altTitle: null,
    searchTitles: [show.name],
    poster: img(show.image?.original || show.image?.medium),
    banner: null,
    color: null,
    status: TVMAZE_STATUS[show.status] || show.status || null,
    statusCode: show.status || null,
    year: show.premiered ? Number(show.premiered.slice(0, 4)) : null,
    episodes: null,
    seasonsCount: seas ? seas.filter((s) => s.number >= 1 && s.premiereDate && Date.parse(s.premiereDate) <= Date.now()).length : null,
    synopsis: desc ? { text: desc, lang: 'en', source: 'TVmaze' } : null,
    next: ne?.airstamp ? { season: ne.season ?? null, episode: ne.number ?? null, airingAt: Date.parse(ne.airstamp), episodeTitle: ne.name || null } : null,
    platforms: tvmazePlatforms(show),
    newSeason: seas ? detectTvNewSeason(seas) : null,
    url: show.url || `https://www.tvmaze.com/shows/${show.id}`,
  };
}

// ---------- Films (Wikipédia) ----------

export function justwatchUrl(title) {
  return `https://www.justwatch.com/fr/recherche?q=${encodeURIComponent(title)}`;
}

export function yearFromText(text = '') {
  const m = String(text).match(/\b(19\d{2}|20\d{2})\b/);
  return m ? Number(m[1]) : null;
}

export function cleanWikiTitle(title = '') {
  return String(title).replace(/\s*\((film|série télévisée|série d'animation|anime|téléfilm)[^)]*\)\s*$/i, '').trim();
}

const DAY = 86_400_000;
const STREAMERS = [
  [/netflix/i, 'Netflix', (t) => `https://www.netflix.com/search?q=${encodeURIComponent(t)}`],
  [/amazon|prime video/i, 'Prime Video', (t) => `https://www.primevideo.com/search?phrase=${encodeURIComponent(t)}`],
  [/apple/i, 'Apple TV+', (t) => `https://tv.apple.com/search?term=${encodeURIComponent(t)}`],
  [/^disney\+|disney plus/i, 'Disney+', () => 'https://www.disneyplus.com/'],
];

/**
 * Plateforme d'un film : un distributeur de streaming connu (Wikidata P750),
 * sinon « Au cinéma » si la sortie est récente (moins de 75 jours) ou à venir.
 */
export function filmPlatforms(title, distributors = [], releaseDate = null, now = Date.now()) {
  const out = [];
  for (const [re, name, url] of STREAMERS) {
    if (distributors.some((d) => re.test(d)) && !out.some((p) => p.name === name)) out.push({ name, url: url(title) });
  }
  if (out.length) return out;
  const at = releaseDate ? Date.parse(releaseDate) : NaN;
  if (Number.isFinite(at) && at > now - 75 * DAY) {
    return [{ name: 'Au cinéma', url: `https://www.allocine.fr/rechercher/?q=${encodeURIComponent(title)}` }];
  }
  return [];
}

export function normalizeFilm(summary, { releaseDate = null, distributors = [], poster = null } = {}) {
  if (!summary) return null;
  const title = cleanWikiTitle(summary.titles?.normalized || summary.title);
  const year = yearFromText(summary.titles?.normalized || summary.title) || yearFromText(summary.description) || (releaseDate ? Number(releaseDate.slice(0, 4)) : null);
  const at = releaseDate ? Date.parse(releaseDate) : NaN;
  const upcoming = Number.isFinite(at) && at > Date.now();
  return {
    id: `wiki:${summary.titles?.canonical || summary.title}`,
    source: 'wiki',
    sourceId: summary.titles?.canonical || summary.title,
    kind: 'film',
    isMovie: true,
    format: 'MOVIE',
    title,
    altTitle: null,
    searchTitles: [title],
    // L'affiche (souvent sur Wikipédia EN) passe avant l'image de l'article FR (parfois un logo).
    poster: img(poster) || img(summary.thumbnail?.source || summary.originalimage?.source),
    banner: null,
    color: null,
    status: upcoming ? 'À venir' : 'Sorti',
    releaseDate: releaseDate || null,
    statusCode: upcoming ? 'NOT_YET_RELEASED' : 'RELEASED',
    year,
    episodes: null,
    synopsis: summary.extract ? { text: summary.extract, lang: 'fr', source: 'Wikipédia', url: summary.content_urls?.desktop?.page } : null,
    next: upcoming ? { season: null, episode: null, airingAt: at, dateOnly: true } : null,
    platforms: filmPlatforms(title, distributors, releaseDate),
    platformUnknown: !filmPlatforms(title, distributors, releaseDate).length,
    searchUrl: justwatchUrl(title),
    newSeason: null,
    url: summary.content_urls?.desktop?.page || null,
    description: summary.description || null,
  };
}

/** Un résumé Wikipédia décrit-il un film ? */
export function isFilmSummary(summary) {
  const desc = String(summary?.description || '').toLowerCase().trim();
  const title = String(summary?.title || '').toLowerCase();
  if (/\((?:[^)]*\b)?film\b/.test(title)) return true;
  return /^(film|long[- ]métrage|téléfilm)\b/.test(desc);
}
