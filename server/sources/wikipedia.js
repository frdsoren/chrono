import { request } from '../http.js';
import { cached, TTL } from '../cache.js';
import { normalizeFilm, isFilmSummary, cleanWikiTitle } from '../normalize.js';

const API = 'https://fr.wikipedia.org/w/api.php';
const REST = 'https://fr.wikipedia.org/api/rest_v1/page/summary/';

const HINTS = {
  anime: 'anime',
  series: 'série télévisée',
  film: 'film',
};

export function searchTitles(q, limit = 5) {
  return cached(`wiki:search:${limit}:${q.toLowerCase()}`, TTL.wiki, async () => {
    const url = `${API}?action=query&list=search&srsearch=${encodeURIComponent(q)}&srlimit=${limit}&srnamespace=0&format=json&utf8=1`;
    const json = await request('wikipedia', url);
    return (json.query?.search || []).map((r) => r.title);
  });
}

export function summary(title) {
  return cached(`wiki:summary:${title}`, TTL.wiki, async () => {
    const json = await request('wikipedia', REST + encodeURIComponent(title.replace(/ /g, '_')), { allow404: true });
    if (!json || json.type === 'disambiguation' || json.type === 'no-extract') return null;
    return json;
  });
}

const norm = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Le titre de l'article correspond-il à un des titres connus ? */
export function titleMatches(articleTitle, candidates) {
  const a = norm(articleTitle);
  if (!a) return false;
  return candidates.some((c) => {
    const n = norm(c);
    if (!n) return false;
    if (a === n) return true;
    // « Frieren » ↔ « Frieren: Beyond Journey's End », « Lupin » ↔ « Lupin (série télévisée) »
    const short = n.split(' ').slice(0, Math.max(1, Math.min(3, n.split(' ').length))).join(' ');
    return (a.length >= 4 && (n.startsWith(a + ' ') || n === a)) || (short.length >= 4 && a.startsWith(short));
  });
}

const KIND_RE = {
  anime: /anim|manga|série|film/i,
  series: /série|feuilleton|minisérie|sitcom|émission/i,
  film: /\bfilm\b/i,
};

/**
 * Cherche un résumé en français pour un titre. Renvoie
 * { text, lang: 'fr', source: 'Wikipédia', url } ou null.
 */
export function frenchSynopsis(titles, kind) {
  const list = [...new Set(titles.filter(Boolean))];
  if (!list.length) return Promise.resolve(null);
  return cached(`wiki:synopsis:${kind}:${list.join('|')}`, TTL.wiki, async () => {
    for (const t of list.slice(0, 2)) {
      const found = await searchTitles(`${t} ${HINTS[kind] || ''}`.trim(), 5);
      for (const candidate of found) {
        if (!titleMatches(candidate, list)) continue;
        const s = await summary(candidate);
        if (!s?.extract) continue;
        const desc = `${s.description || ''} ${s.title}`;
        if (!KIND_RE[kind]?.test(desc) && !KIND_RE[kind]?.test(s.extract.slice(0, 300))) continue;
        return { text: s.extract, lang: 'fr', source: 'Wikipédia', url: s.content_urls?.desktop?.page };
      }
    }
    return null;
  });
}

/** Date de sortie en France (ou la plus ancienne) via Wikidata, propriété P577. */
export function releaseDate(qid) {
  if (!qid) return Promise.resolve(null);
  return cached(`wikidata:release:${qid}`, TTL.wiki, async () => {
    const url = `https://www.wikidata.org/w/api.php?action=wbgetclaims&entity=${encodeURIComponent(qid)}&property=P577&format=json`;
    const json = await request('wikipedia', url);
    const claims = json.claims?.P577 || [];
    let fr = null;
    let earliest = null;
    for (const c of claims) {
      const v = c.mainsnak?.datavalue?.value;
      if (!v?.time || v.precision < 11) continue; // jour précis uniquement
      const iso = v.time.replace(/^\+/, '').slice(0, 10);
      const isFr = (c.qualifiers?.P291 || []).some((q) => q.datavalue?.value?.id === 'Q142');
      if (isFr) fr = iso;
      if (!earliest || iso < earliest) earliest = iso;
    }
    return fr || earliest;
  });
}

export async function getFilm(title) {
  return cached(`wiki:film:${title}`, TTL.title, async () => {
    const s = await summary(title);
    if (!s) return null;
    const date = await releaseDate(s.wikibase_item).catch(() => null);
    return normalizeFilm(s, { releaseDate: date });
  });
}

export function searchFilms(q, limit = 4) {
  return cached(`wiki:films:${limit}:${q.toLowerCase()}`, TTL.search, async () => {
    const titles = await searchTitles(`${q} film`, 8);
    const out = [];
    for (const t of titles) {
      if (out.length >= limit) break;
      const s = await summary(t).catch(() => null);
      if (!s || !isFilmSummary(s)) continue;
      out.push(normalizeFilm(s));
    }
    return out;
  });
}

/** Trouve l'article d'un film à partir de son titre (anglais) et renvoie la fiche. */
export function findFilm(title) {
  return cached(`wiki:findfilm:${title.toLowerCase()}`, TTL.title, async () => {
    const titles = await searchTitles(`${title} film`, 6);
    for (const t of titles) {
      const s = await summary(t).catch(() => null);
      if (!s || !isFilmSummary(s)) continue;
      if (!titleMatches(cleanWikiTitle(t), [title]) && !titleMatches(t, [title])) continue;
      return normalizeFilm(s);
    }
    return null;
  });
}
