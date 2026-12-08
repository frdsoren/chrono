import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filmPlatforms } from '../server/normalize.js';
import { pickReleaseDate, groupRows } from '../server/sources/films.js';

const NOW = Date.parse('2026-12-08T12:00:00Z');

test('plateforme d’un film : distributeur de streaming', () => {
  assert.deepEqual(filmPlatforms('Steps', ['Netflix'], '2026-11-20', NOW).map((p) => p.name), ['Netflix']);
  assert.deepEqual(filmPlatforms('X', ['Amazon MGM Studios', 'Apple TV+'], null, NOW).map((p) => p.name), ['Prime Video', 'Apple TV+']);
});

test('plateforme d’un film : au cinéma si récent ou à venir, sinon inconnue', () => {
  assert.deepEqual(filmPlatforms('Dune', ['Warner Bros. Pictures'], '2026-11-20', NOW).map((p) => p.name), ['Au cinéma']);
  assert.deepEqual(filmPlatforms('Dune', [], '2027-03-01', NOW).map((p) => p.name), ['Au cinéma']);
  assert.deepEqual(filmPlatforms('Dune', [], '2021-09-15', NOW), []);
  assert.deepEqual(filmPlatforms('Dune', [], null, NOW), []);
});

test('date de sortie : la France d’abord, sinon la plus ancienne', () => {
  assert.equal(pickReleaseDate([{ date: '2026-11-20', country: 'Q30' }, { date: '2026-12-03', country: 'Q142' }]), '2026-12-03');
  assert.equal(pickReleaseDate([{ date: '2026-11-20', country: 'Q30' }, { date: '2026-10-01', country: null }]), '2026-10-01');
  assert.equal(pickReleaseDate([]), null);
});

test('regroupe les lignes SPARQL par film', () => {
  const row = (date, country, dist) => ({
    film: { value: 'http://www.wikidata.org/entity/Q1' },
    links: { value: '30' },
    fr: { value: 'https://fr.wikipedia.org/wiki/Dune_(film,_2021)' },
    en: { value: 'https://en.wikipedia.org/wiki/Dune_(2021_film)' },
    date: { value: date + 'T00:00:00Z' },
    ...(country ? { country: { value: 'http://www.wikidata.org/entity/' + country } } : {}),
    ...(dist ? { distLabel: { value: dist } } : {}),
  });
  const [f] = groupRows([row('2021-09-15', 'Q142', 'Warner Bros.'), row('2021-10-22', 'Q30', 'Warner Bros.'), row('2021-09-15', 'Q142', 'HBO Max')]);
  assert.equal(f.qid, 'Q1');
  assert.equal(f.fr, 'Dune (film, 2021)');
  assert.equal(f.en, 'Dune (2021 film)');
  assert.equal(f.dates.length, 2);
  assert.equal(f.release, '2021-09-15');
  assert.deepEqual(f.distributors.sort(), ['HBO Max', 'Warner Bros.']);
});
