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

export function summary(title, lang = 'fr') {
  const base = lang === 'fr' ? REST : `https://${lang}.wikipedia.org/api/rest_v1/page/summary/`;
  return cached(`wiki:summary:${lang === 'fr' ? '' : lang + ':'}${title}`, TTL.wiki, async () => {
    const json = await request('wikipedia', base + encodeURIComponent(title.replace(/ /g, '_')), { allow404: true });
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

/**
 * Résumés et images de plusieurs articles en une seule requête (20 titres par lot).
 * Renvoie une Map titre demandé → objet au format « page/summary ».
 */
export async function summaries(titles, lang = 'fr') {
  const out = new Map();
  const list = [...new Set(titles.filter(Boolean))];
  for (let i = 0; i < list.length; i += 20) {
    const chunk = list.slice(i, i + 20);
    const pages = await cached(`wiki:batch2:${lang}:${chunk.join('|')}`, TTL.wiki, async () => {
      const url =
        `https://${lang}.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&redirects=1` +
        `&prop=extracts|pageimages|description&exintro=1&explaintext=1&exlimit=20&piprop=thumbnail&pithumbsize=500&pilimit=20&pilicense=any` +
        `&titles=${encodeURIComponent(chunk.join('|'))}`;
      const json = await request('wikipedia', url);
      const alias = new Map();
      for (const n of json.query?.normalized || []) alias.set(n.to, n.from);
      for (const r of json.query?.redirects || []) alias.set(r.to, alias.get(r.from) || r.from);
      return (json.query?.pages || [])
        .filter((p) => !p.missing)
        .map((p) => ({
          asked: alias.get(p.title) || p.title,
          title: p.title,
          titles: { canonical: p.title.replace(/ /g, '_'), normalized: p.title },
          extract: p.extract ? p.extract.split('\n').filter(Boolean).slice(0, 2).join('\n') : null,
          description: p.description || null,
          thumbnail: p.thumbnail ? { source: p.thumbnail.source } : null,
          content_urls: { desktop: { page: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, '_'))}` } },
        }));
    });
    for (const p of pages) {
      out.set(p.asked, p);
      out.set(p.title, p);
    }
  }
  return out;
}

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
