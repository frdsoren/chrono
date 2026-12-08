import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTsv, seasonLabel } from '../server/sources/netflix.js';

const TSV = [
  'country_name\tcountry_iso2\tweek\tcategory\tweekly_rank\tshow_title\tseason_title\tcumulative_weeks_in_top_10',
  'France\tFR\t2026-11-22\tTV\t1\tOld Show\tOld Show: Season 1\t3',
  'France\tFR\t2026-11-29\tTV\t2\tLupin\tLupin: Part 4\t6',
  'France\tFR\t2026-11-29\tTV\t1\tFrom\tFrom: Season 1\t1',
  'France\tFR\t2026-11-29\tFilms\t1\tSteps\tN/A\t2',
  'Belgium\tBE\t2026-11-29\tFilms\t1\tPacífico\tN/A\t1',
  'France\tFR\t2026-11-15\tFilms\t1\tAncien film\tN/A\t1',
  '',
].join('\r\n');

test('garde la dernière semaine par pays, séries et films séparés', () => {
  const all = parseTsv(TSV);
  assert.equal(all.FR.week, '2026-11-29');
  assert.deepEqual(all.FR.series.map((r) => [r.rank, r.title]), [[1, 'From'], [2, 'Lupin']]);
  assert.deepEqual(all.FR.films.map((r) => r.title), ['Steps']);
  assert.equal(all.FR.films[0].season, null);
  assert.equal(all.FR.series[1].season, 'Lupin: Part 4');
  assert.equal(all.FR.series[1].weeks, 6);
  assert.deepEqual(all.BE.films.map((r) => r.title), ['Pacífico']);
  assert.equal(all.CH, undefined);
});

test('refuse un TSV sans les colonnes attendues', () => {
  assert.throws(() => parseTsv('a\tb\n1\t2'), /colonne/);
});

test('libellés de saison en français', () => {
  assert.equal(seasonLabel('Lupin: Part 4', 'Lupin'), 'Partie 4');
  assert.equal(seasonLabel('From: Season 2', 'From'), 'Saison 2');
  assert.equal(seasonLabel('The Countess: Limited Series', 'The Countess'), 'Mini-série');
  assert.equal(seasonLabel(null, 'X'), null);
});
