import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectAnimeNewSeason, detectTvNewSeason, seasonNumberFromTitle, fuzzyDate } from '../server/normalize.js';

const NOW = Date.parse('2026-12-08T12:00:00Z');

test('animé : une suite NOT_YET_RELEASED est une nouvelle saison annoncée', () => {
  const media = {
    relations: {
      edges: [
        { relationType: 'PREQUEL', node: { id: 1, status: 'FINISHED', title: { romaji: 'X' } } },
        { relationType: 'SEQUEL', node: { id: 2, status: 'NOT_YET_RELEASED', format: 'TV', startDate: { year: 2027, month: 4 }, title: { romaji: 'X 4th Season' } } },
      ],
    },
  };
  assert.deepEqual(detectAnimeNewSeason(media), { label: 'Saison 4 annoncée', date: '2027-04', sequelId: 2 });
});

test('animé : une suite déjà diffusée ne compte pas', () => {
  const media = { relations: { edges: [{ relationType: 'SEQUEL', node: { id: 2, status: 'FINISHED', title: { romaji: 'X 2nd Season' } } }] } };
  assert.equal(detectAnimeNewSeason(media), null);
});

test('animé : un film annoncé et une suite sans numéro', () => {
  const film = { relations: { edges: [{ relationType: 'SEQUEL', node: { id: 3, status: 'NOT_YET_RELEASED', format: 'MOVIE', startDate: {}, title: { romaji: 'X Movie' } } }] } };
  assert.equal(detectAnimeNewSeason(film).label, 'Film annoncé');
  assert.equal(detectAnimeNewSeason(film).date, null);
  const arc = { relations: { edges: [{ relationType: 'SEQUEL', node: { id: 4, status: 'NOT_YET_RELEASED', format: 'TV', startDate: { year: 2027 }, title: { romaji: 'X: Final Arc' } } }] } };
  assert.deepEqual(detectAnimeNewSeason(arc), { label: 'Nouvelle saison annoncée', date: '2027', sequelId: 4 });
});

test('série : saison suivante sans date', () => {
  const seasons = [
    { number: 1, premiereDate: '2022-02-18' },
    { number: 2, premiereDate: '2025-01-17' },
    { number: 3, premiereDate: null },
  ];
  assert.deepEqual(detectTvNewSeason(seasons, NOW), { label: 'Saison 3 annoncée', date: null });
});

test('série : saison suivante avec une date future', () => {
  const seasons = [
    { number: 1, premiereDate: '2024-01-01' },
    { number: 2, premiereDate: '2027-03-05' },
  ];
  assert.deepEqual(detectTvNewSeason(seasons, NOW), { label: 'Saison 2 annoncée', date: '2027-03-05' });
});

test('série : rien d’annoncé, ou série jamais diffusée', () => {
  assert.equal(detectTvNewSeason([{ number: 1, premiereDate: '2020-01-01' }, { number: 2, premiereDate: '2021-01-01' }], NOW), null);
  assert.equal(detectTvNewSeason([{ number: 1, premiereDate: null }], NOW), null);
  assert.equal(detectTvNewSeason([], NOW), null);
  // Les épisodes spéciaux (saison 0) sont ignorés.
  assert.equal(detectTvNewSeason([{ number: 0, premiereDate: null }, { number: 1, premiereDate: '2020-01-01' }], NOW), null);
});

test('numéro de saison lu dans un titre', () => {
  assert.equal(seasonNumberFromTitle('Sousou no Frieren 2nd Season'), 2);
  assert.equal(seasonNumberFromTitle('One Punch Man Season 3'), 3);
  assert.equal(seasonNumberFromTitle('Frieren'), null);
  assert.equal(fuzzyDate({ year: 2027, month: 1, day: 6 }), '2027-01-06');
  assert.equal(fuzzyDate({ year: null }), null);
});
