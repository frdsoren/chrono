import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeAnime, normalizeShow, normalizeFilm, stripHtml, platformName, anilistPlatforms, isFilmSummary, img } from '../server/normalize.js';

const anime = {
  id: 154587,
  format: 'TV',
  status: 'RELEASING',
  episodes: 28,
  title: { romaji: 'Sousou no Frieren', english: 'Frieren: Beyond Journey’s End', native: '葬送のフリーレン' },
  coverImage: { large: 'https://s4.anilist.co/file/a.jpg', color: '#bbf1a1' },
  description: 'The adventure is over<br>but life goes on.<i>(Source: Crunchyroll)</i>',
  startDate: { year: 2023, month: 9, day: 29 },
  nextAiringEpisode: { episode: 12, airingAt: 1800000000 },
  externalLinks: [
    { site: 'Official Site', url: 'https://frieren-anime.jp/', type: 'INFO', language: 'Japanese' },
    { site: 'Netflix', url: 'https://www.netflix.com/title/1', type: 'STREAMING', language: null },
    { site: 'Crunchyroll', url: 'https://www.crunchyroll.com/x', type: 'STREAMING', language: null },
    { site: 'Abema', url: 'https://abema.tv/x', type: 'STREAMING', language: 'Japanese' },
  ],
  relations: { edges: [] },
};

test('un animé AniList prend la forme commune', () => {
  const n = normalizeAnime(anime);
  assert.equal(n.id, 'anilist:154587');
  assert.equal(n.source, 'anilist');
  assert.equal(n.kind, 'anime');
  assert.equal(n.title, 'Frieren: Beyond Journey’s End');
  assert.equal(n.color, '#bbf1a1');
  assert.equal(n.status, 'En cours');
  assert.equal(n.poster, 'https://s4.anilist.co/file/a.jpg');
  assert.deepEqual(n.next, { season: null, episode: 12, airingAt: 1800000000 * 1000 });
  assert.deepEqual(n.synopsis, { text: 'The adventure is over\nbut life goes on.', lang: 'en', source: 'AniList' });
  // Seuls les liens STREAMING non japonais, Crunchyroll avant Netflix.
  assert.deepEqual(n.platforms.map((p) => p.name), ['Crunchyroll', 'Netflix']);
  assert.equal(n.newSeason, null);
});

test('une série TVmaze prend la forme commune', () => {
  const show = {
    id: 44933,
    name: 'Severance',
    type: 'Scripted',
    status: 'Running',
    premiered: '2022-02-18',
    summary: '<p>Mark leads a team.</p>',
    image: { medium: 'https://static.tvmaze.com/m.jpg', original: 'https://static.tvmaze.com/o.jpg' },
    webChannel: { name: 'Apple TV', officialSite: 'https://tv.apple.com/' },
    network: null,
    officialSite: 'https://tv.apple.com/show/severance',
    _embedded: {
      nextepisode: { season: 3, number: 1, airstamp: '2027-01-15T02:00:00+00:00', name: 'Hello' },
    },
  };
  const n = normalizeShow(show);
  assert.equal(n.id, 'tvmaze:44933');
  assert.equal(n.kind, 'series');
  assert.equal(n.status, 'En cours');
  assert.deepEqual(n.platforms, [{ name: 'Apple TV+', url: 'https://tv.apple.com/show/severance' }]);
  assert.equal(n.next.airingAt, Date.parse('2027-01-15T02:00:00Z'));
  assert.equal(n.next.season, 3);
  assert.equal(n.synopsis.text, 'Mark leads a team.');
});

test('un film Wikipédia prend la forme commune', () => {
  const n = normalizeFilm(
    {
      title: 'Inception',
      titles: { canonical: 'Inception', normalized: 'Inception' },
      description: 'film de Christopher Nolan sorti en 2010',
      extract: 'Inception est un film…',
      thumbnail: { source: 'https://upload.wikimedia.org/x.jpg' },
      content_urls: { desktop: { page: 'https://fr.wikipedia.org/wiki/Inception' } },
    },
    { releaseDate: '2010-07-21' },
  );
  assert.equal(n.id, 'wiki:Inception');
  assert.equal(n.kind, 'film');
  assert.equal(n.year, 2010);
  assert.equal(n.status, 'Sorti');
  assert.equal(n.next, null);
  assert.equal(n.platformUnknown, true); // sorti il y a longtemps, pas de distributeur connu
  assert.equal(n.searchUrl, 'https://www.justwatch.com/fr/recherche?q=Inception');
  assert.equal(n.synopsis.lang, 'fr');
});

test('noms de plateformes harmonisés', () => {
  assert.equal(platformName('Amazon Prime Video'), 'Prime Video');
  assert.equal(platformName('Disney Plus'), 'Disney+');
  assert.equal(platformName('Animation Digital Network'), 'ADN');
  assert.equal(platformName('Apple TV'), 'Apple TV+');
  assert.equal(platformName('Canal+'), 'Canal+');
  assert.deepEqual(anilistPlatforms([{ site: 'Netflix', url: 'a', type: 'STREAMING' }, { site: 'Netflix', url: 'b', type: 'STREAMING' }]).length, 1);
});

test('stripHtml retire le HTML et décode les entités', () => {
  assert.equal(stripHtml('<b>Tom &amp; Jerry</b> &quot;ok&quot;'), 'Tom & Jerry "ok"');
  assert.equal(stripHtml(null), '');
});

test('reconnaît un article de film', () => {
  assert.equal(isFilmSummary({ title: 'Inception', description: 'film de Christopher Nolan' }), true);
  assert.equal(isFilmSummary({ title: 'Dune (film, 2021)', description: '' }), true);
  assert.equal(isFilmSummary({ title: 'Hans Zimmer', description: 'compositeur de musiques de film allemand' }), false);
});

test('les images ne viennent que des CDN connus', () => {
  assert.equal(img('https://static.tvmaze.com/x.jpg'), 'https://static.tvmaze.com/x.jpg');
  assert.equal(img('http://static.tvmaze.com/x.jpg'), null);
  assert.equal(img('https://evil.example/x.jpg'), null);
  assert.equal(img(null), null);
});
