// Top 10 Netflix officiel (fichiers TSV publics de Tudum).
import { createReadStream } from 'node:fs';
import { mkdir, stat, writeFile, rename } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import path from 'node:path';
import { request, USER_AGENT } from '../http.js';
import { cached, TTL, DATA_DIR } from '../cache.js';

const URLS = [
  'https://www.netflix.com/tudum/top10/data/all-weeks-countries.tsv',
];
const LANDING = 'https://www.netflix.com/tudum/top10';
const FILE = path.join(DATA_DIR, 'netflix-countries.tsv');

/**
 * Lit les lignes du TSV et garde, pour chaque pays, la semaine la plus récente,
 * séparée en séries (« TV ») et films (« Films »).
 */
export function createTsvParser() {
  let cols = null;
  const byCountry = new Map();
  return {
    line(raw) {
      const line = raw.replace(/\r$/, '');
      if (!line) return;
      const parts = line.split('\t');
      if (!cols) {
        cols = Object.fromEntries(parts.map((h, i) => [h.trim(), i]));
        for (const need of ['country_iso2', 'week', 'category', 'weekly_rank', 'show_title']) {
          if (!(need in cols)) throw new Error(`colonne « ${need} » absente du TSV Netflix`);
        }
        return;
      }
      const country = parts[cols.country_iso2];
      const week = parts[cols.week];
      let entry = byCountry.get(country);
      if (!entry || week > entry.week) {
        entry = { week, series: [], films: [] };
        byCountry.set(country, entry);
      } else if (week < entry.week) return;
      const category = parts[cols.category] || '';
      const row = {
        rank: Number(parts[cols.weekly_rank]),
        title: parts[cols.show_title],
        season: 'season_title' in cols ? normalizeSeason(parts[cols.season_title]) : null,
        weeks: 'cumulative_weeks_in_top_10' in cols ? Number(parts[cols.cumulative_weeks_in_top_10]) || null : null,
      };
      if (/^tv/i.test(category)) entry.series.push(row);
      else if (/^films?/i.test(category)) entry.films.push(row);
    },
    result() {
      const out = {};
      for (const [c, e] of byCountry) {
        e.series.sort((a, b) => a.rank - b.rank);
        e.films.sort((a, b) => a.rank - b.rank);
        out[c] = e;
      }
      return out;
    },
  };
}

export function parseTsv(text) {
  const p = createTsvParser();
  for (const line of text.split('\n')) p.line(line);
  return p.result();
}

function normalizeSeason(s) {
  if (!s || s === 'N/A') return null;
  return s;
}

/** « Lupin: Part 4 » → « Partie 4 » ; « The Body: Season 1 » → « Saison 1 ». */
export function seasonLabel(seasonTitle, showTitle) {
  if (!seasonTitle) return null;
  let s = seasonTitle.startsWith(showTitle + ':') ? seasonTitle.slice(showTitle.length + 1).trim() : seasonTitle;
  s = s
    .replace(/^Season (\d+)$/i, 'Saison $1')
    .replace(/^Part (\d+)$/i, 'Partie $1')
    .replace(/^Limited Series$/i, 'Mini-série')
    .replace(/^Volume (\d+)$/i, 'Volume $1');
  return s;
}

async function findUrlFromLanding() {
  const html = await request('netflix', LANDING, { as: 'text' });
  const m = html.match(/https?:\/\/[^"'\s]+all-weeks-countries\.tsv/) || html.match(/["'](\/[^"'\s]*all-weeks-countries\.tsv)/);
  if (!m) return null;
  return m[0].startsWith('http') ? m[0] : new URL(m[1], LANDING).href;
}

async function download() {
  let lastErr;
  const candidates = [...URLS];
  for (let i = 0; i < candidates.length; i++) {
    try {
      const res = await fetch(candidates[i], { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(120_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      if (!text.startsWith('country_name') && !text.includes('country_iso2')) throw new Error('format inattendu');
      await mkdir(DATA_DIR, { recursive: true });
      const tmp = FILE + '.tmp';
      await writeFile(tmp, text);
      await rename(tmp, FILE);
      return parseTsv(text);
    } catch (err) {
      lastErr = err;
      if (i === candidates.length - 1) {
        const alt = await findUrlFromLanding().catch(() => null);
        if (alt && !candidates.includes(alt)) candidates.push(alt);
      }
    }
  }
  throw new Error(`Top 10 Netflix indisponible (${lastErr?.message})`);
}

async function parseFile() {
  const p = createTsvParser();
  const rl = createInterface({ input: createReadStream(FILE), crlfDelay: Infinity });
  for await (const line of rl) p.line(line);
  return p.result();
}

/** Classement de toutes les pays, téléchargé au plus une fois par jour. */
export function allCountries() {
  return cached('netflix:countries', TTL.top, async () => {
    try {
      const st = await stat(FILE);
      if (Date.now() - st.mtimeMs < TTL.top) return await parseFile();
    } catch {}
    try {
      return await download();
    } catch (err) {
      // Dernier recours : un fichier plus ancien sur le disque.
      try {
        await stat(FILE);
        return await parseFile();
      } catch {}
      throw err;
    }
  });
}

export async function topFor(country) {
  const all = await allCountries();
  return all[country] || null;
}
