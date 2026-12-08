import { request } from '../http.js';
import { cached, TTL } from '../cache.js';
import { normalizeAnime, detectAnimeNewSeason } from '../normalize.js';

const ENDPOINT = 'https://graphql.anilist.co';

const MEDIA_FIELDS = `
  id siteUrl format status episodes seasonYear isAdult
  title { romaji english native }
  coverImage { extraLarge large color }
  bannerImage
  description(asHtml: false)
  startDate { year month day }
  nextAiringEpisode { episode airingAt }
  externalLinks { site url type language }
  relations { edges { relationType node { id type format status startDate { year month day } title { romaji english native } } } }
`;

const LIGHT_FIELDS = `
  id siteUrl format status episodes seasonYear isAdult
  title { romaji english native }
  coverImage { large color }
  startDate { year month day }
  nextAiringEpisode { episode airingAt }
  externalLinks { site url type language }
`;

async function gql(query, variables) {
  const json = await request('anilist', ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  if (json.errors?.length && !json.data) throw new Error(`AniList : ${json.errors[0].message}`);
  return json.data;
}

export function search(q) {
  return cached(`anilist:search:${q.toLowerCase()}`, TTL.search, async () => {
    const data = await gql(
      `query($q: String) { Page(perPage: 10) { media(search: $q, type: ANIME, isAdult: false, sort: SEARCH_MATCH) { ${MEDIA_FIELDS} } } }`,
      { q },
    );
    return data.Page.media.map(normalizeAnime);
  });
}

export function getTitle(id) {
  return cached(`anilist:title:${id}`, TTL.title, async () => {
    const data = await gql(`query($id: Int) { Media(id: $id, type: ANIME) { ${MEDIA_FIELDS} } }`, { id: Number(id) });
    if (!data.Media) return null;
    return normalizeAnime(data.Media);
  });
}

/** Plusieurs animés en une requête (pour « Ma liste »). */
export async function getMany(ids) {
  const nums = [...new Set(ids.map(Number).filter(Number.isFinite))].sort((a, b) => a - b);
  if (!nums.length) return [];
  return cached(`anilist:many:${nums.join(',')}`, TTL.schedule, async () => {
    const data = await gql(
      `query($ids: [Int]) { Page(perPage: 50) { media(id_in: $ids, type: ANIME) { ${MEDIA_FIELDS} } } }`,
      { ids: nums },
    );
    return data.Page.media.map(normalizeAnime);
  });
}

/** Planning d'un jour UTC (AAAA-MM-JJ), partagé entre tous les fuseaux. */
function scheduleDay(date) {
  const from = Date.parse(`${date}T00:00:00Z`) / 1000;
  const to = from + 86400;
  return cached(`anilist:schedule-day:${date}`, TTL.schedule, async () => {
    const out = [];
    for (let page = 1; page <= 6; page++) {
      const data = await gql(
        `query($from: Int, $to: Int, $page: Int) { Page(page: $page, perPage: 50) {
          pageInfo { hasNextPage }
          airingSchedules(airingAt_greater: $from, airingAt_lesser: $to, sort: TIME) {
            id episode airingAt media { ${LIGHT_FIELDS} }
          } } }`,
        { from: from - 1, to, page },
      );
      for (const s of data.Page.airingSchedules) {
        if (!s.media || s.media.isAdult) continue;
        const item = normalizeAnime(s.media);
        item.next = { season: item.next?.season ?? null, episode: s.episode, airingAt: s.airingAt * 1000 };
        item.scheduleId = `anilist-ep:${s.id}`;
        out.push(item);
      }
      if (!data.Page.pageInfo.hasNextPage) break;
    }
    return out;
  });
}

/** Planning de diffusion entre deux horodatages (millisecondes UTC). */
export async function schedule(fromMs, toMs) {
  const dates = [];
  const start = new Date(fromMs);
  start.setUTCHours(0, 0, 0, 0);
  for (let t = start.getTime(); t < toMs; t += 86_400_000) dates.push(new Date(t).toISOString().slice(0, 10));
  const out = [];
  // Séquentiel : la file AniList sérialise de toute façon les requêtes.
  for (const d of dates) out.push(...(await scheduleDay(d)));
  return out.filter((x) => x.next.airingAt >= fromMs && x.next.airingAt < toMs);
}

export function trending() {
  return cached('anilist:trending', TTL.top, async () => {
    const data = await gql(
      `{ Page(perPage: 10) { media(type: ANIME, sort: TRENDING_DESC, isAdult: false) { ${MEDIA_FIELDS} } } }`,
    );
    return data.Page.media.map(normalizeAnime);
  });
}

/** Suites annoncées populaires : animés à venir qui ont une préquelle. */
export function upcomingSequels() {
  return cached('anilist:upcoming-sequels', TTL.title, async () => {
    const data = await gql(
      `{ Page(perPage: 40) { media(type: ANIME, status: NOT_YET_RELEASED, sort: POPULARITY_DESC, isAdult: false) {
        ${MEDIA_FIELDS}
      } } }`,
    );
    const out = [];
    for (const m of data.Page.media) {
      const prequel = m.relations?.edges?.find((e) => e.relationType === 'PREQUEL' && e.node?.type === 'ANIME');
      if (!prequel) continue;
      // On présente la fiche de la suite, avec le badge « Saison N annoncée ».
      const item = normalizeAnime(m);
      const asSequel = { relations: { edges: [{ relationType: 'SEQUEL', node: m }] } };
      item.newSeason = detectAnimeNewSeason(asSequel);
      out.push(item);
    }
    return out;
  });
}
