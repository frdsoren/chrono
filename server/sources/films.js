// Films : sorties récentes et grosses sorties à venir (Wikidata, sans clé),
// affiches de Wikipédia EN, résumés de Wikipédia FR.
import { request } from '../http.js';
import { cached, TTL } from '../cache.js';
import { normalizeFilm } from '../normalize.js';
import { summary, summaries } from './wikipedia.js';

const SPARQL = 'https://query.wikidata.org/sparql';
const DAY = 86_400_000;
const FRANCE = 'Q142';

async function sparql(query) {
  const json = await request('wikidata', `${SPARQL}?query=${encodeURIComponent(query)}`, {
    headers: { Accept: 'application/sparql-results+json' },
    timeout: 90_000,
    retries: 1,
  });
  return json.results?.bindings || [];
}

const iso = (ms) => new Date(ms).toISOString().slice(0, 19) + 'Z';
const titleFromUrl = (url) => (url ? decodeURIComponent(url.split('/wiki/')[1] || '').replace(/_/g, ' ') : null);

/**
 * Date retenue pour un film : la sortie en France si elle est connue,
 * sinon la plus ancienne date de sortie (souvent un festival ou les États-Unis).
 */
export function pickReleaseDate(dates) {
  const fr = dates.filter((d) => d.country === FRANCE).map((d) => d.date).sort();
  if (fr.length) return fr[0];
  const all = dates.map((d) => d.date).sort();
  return all[0] || null;
}

/** Regroupe les lignes SPARQL par film. */
export function groupRows(rows) {
  const films = new Map();
  for (const b of rows) {
    const id = b.film.value.split('/').pop();
    let f = films.get(id);
    if (!f) {
      f = { qid: id, links: Number(b.links?.value) || 0, fr: titleFromUrl(b.fr?.value), en: titleFromUrl(b.en?.value), dates: [], distributors: new Set() };
      films.set(id, f);
    }
    const date = b.date?.value?.slice(0, 10);
    if (date && !f.dates.some((d) => d.date === date && d.country === (b.country?.value.split('/').pop() || null))) {
      f.dates.push({ date, country: b.country?.value.split('/').pop() || null });
    }
    if (b.distLabel?.value) f.distributors.add(b.distLabel.value);
  }
  return [...films.values()].map((f) => {
    const precise = f.dates.filter((d) => !d.date.endsWith('-01-01'));
    const dates = precise.length ? precise : f.dates;
    return { ...f, dates, distributors: [...f.distributors], release: pickReleaseDate(dates) };
  });
}

/**
 * Requête SPARQL. Les « films » sont très nombreux : pour eux, on évite les
 * filtres coûteux (rang, précision) et on relève le seuil de notoriété.
 * Les « projets de film » et « films d'animation » sont peu nombreux : filtres complets.
 */
function query(types, from, to, minLinks, strict) {
  return `SELECT ?film ?date ?country ?links ?fr ?en ?distLabel WHERE {
  VALUES ?type { ${types.map((t) => 'wd:' + t).join(' ')} }
  ?film wdt:P31 ?type ; p:P577 ?st ; wikibase:sitelinks ?links .
  FILTER(?links >= ${minLinks})
  ?st ps:P577 ?date .
  ${strict ? '?st psv:P577/wikibase:timePrecision ?prec ; wikibase:rank ?rank . FILTER(?prec >= 11 && ?rank != wikibase:DeprecatedRank)' : ''}
  FILTER(?date >= "${iso(from)}"^^xsd:dateTime && ?date < "${iso(to)}"^^xsd:dateTime)
  OPTIONAL { ?st pq:P291 ?country }
  ?fr schema:about ?film ; schema:isPartOf <https://fr.wikipedia.org/> .
  OPTIONAL { ?en schema:about ?film ; schema:isPartOf <https://en.wikipedia.org/> }
  OPTIONAL { ?film wdt:P750 ?dist . ?dist rdfs:label ?distLabel . FILTER(LANG(?distLabel) = "en") }
}`;
}

async function rowsBetween(from, to, minLinks) {
  const [films, projects] = await Promise.all([
    sparql(query(['Q11424'], from, to, minLinks + 4, false)),
    sparql(query(['Q18011172', 'Q202866', 'Q24869'], from, to, minLinks, true)).catch(() => []),
  ]);
  return [...films, ...projects];
}

async function build(from, to, minLinks, keep, filter) {
  const rows = await rowsBetween(from, to, minLinks);
  const list = groupRows(rows)
    .filter((f) => f.release && filter(Date.parse(f.release)))
    .sort((a, b) => b.links - a.links)
    .slice(0, keep);
  // Deux requêtes groupées : résumés FR, puis affiches EN (Wikipédia FR n'héberge pas les affiches).
  const fr = await summaries(list.map((f) => f.fr), 'fr');
  const withEn = list.filter((f) => f.en);
  const en = withEn.length ? await summaries(withEn.map((f) => f.en), 'en') : new Map();
  const items = [];
  for (const f of list) {
    const s = fr.get(f.fr);
    if (!s) continue;
    const item = normalizeFilm(s, { releaseDate: f.release, distributors: f.distributors, poster: en.get(f.en)?.thumbnail?.source || null });
    item.popularity = f.links;
    items.push(item);
  }
  return items;
}

/** Films sortis ces dernières semaines (en France si possible), les plus connus. */
export function recent() {
  return cached('films:v4:recent', TTL.top, async () => {
    const now = Date.now();
    const items = await build(now - 120 * DAY, now + DAY, 8, 12, (t) => t <= now && t >= now - 45 * DAY);
    return items.sort((a, b) => b.releaseDate.localeCompare(a.releaseDate));
  });
}

/** Grosses sorties des 14 prochains mois, par date. */
export function upcoming() {
  return cached('films:v4:upcoming', TTL.top, async () => {
    const now = Date.now();
    const items = await build(now - 60 * DAY, now + 430 * DAY, 6, 16, (t) => t > now);
    return items.sort((a, b) => a.releaseDate.localeCompare(b.releaseDate));
  });
}

/** Fiche d'un film à partir du titre de son article Wikipédia FR. */
export function getFilm(title) {
  return cached(`films:title:${title}`, TTL.title, async () => {
    const s = await summary(title);
    if (!s) return null;
    const facts = s.wikibase_item ? await filmFacts(s.wikibase_item).catch(() => null) : null;
    let poster = null;
    if (facts?.en) {
      const en = await summary(facts.en, 'en').catch(() => null);
      poster = en?.thumbnail?.source || null;
    }
    return normalizeFilm(s, { releaseDate: facts?.release || null, distributors: facts?.distributors || [], poster });
  });
}

/** Date de sortie, distributeurs et article EN d'un film (Wikidata). */
export function filmFacts(qid) {
  return cached(`wikidata:facts:${qid}`, TTL.wiki, async () => {
    const url = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(qid)}&props=claims|sitelinks&sitefilter=enwiki&format=json`;
    const json = await request('wikidata', url);
    const e = json.entities?.[qid];
    if (!e) return null;
    const dates = [];
    for (const c of e.claims?.P577 || []) {
      if (c.rank === 'deprecated') continue;
      const v = c.mainsnak?.datavalue?.value;
      if (!v?.time || v.precision < 11) continue;
      const country = c.qualifiers?.P291?.[0]?.datavalue?.value?.id || null;
      dates.push({ date: v.time.replace(/^\+/, '').slice(0, 10), country });
    }
    const distIds = (e.claims?.P750 || []).map((c) => c.mainsnak?.datavalue?.value?.id).filter(Boolean).slice(0, 10);
    let distributors = [];
    if (distIds.length) {
      const labels = await request('wikidata', `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${distIds.join('|')}&props=labels&languages=en&format=json`);
      distributors = Object.values(labels.entities || {}).map((x) => x.labels?.en?.value).filter(Boolean);
    }
    return { release: pickReleaseDate(dates), distributors, en: e.sitelinks?.enwiki?.title || null };
  });
}
