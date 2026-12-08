// Heures toujours calculées dans le navigateur, à partir d'horodatages UTC.
import { getSettings } from './store.js';

export const QUICK_TZ = [
  { id: 'auto', label: 'Auto' },
  { id: 'Europe/Paris', label: 'Paris' },
  { id: 'America/Toronto', label: 'Montréal' },
  { id: 'Asia/Tokyo', label: 'Tokyo' },
];

const CITY = {
  'Europe/Paris': 'Paris',
  'America/Toronto': 'Montréal',
  'America/Montreal': 'Montréal',
  'Asia/Tokyo': 'Tokyo',
  'Europe/Brussels': 'Bruxelles',
  'Europe/Zurich': 'Zurich',
  'Europe/London': 'Londres',
  'America/New_York': 'New York',
  'America/Los_Angeles': 'Los Angeles',
  'Indian/Reunion': 'La Réunion',
  'America/Guadeloupe': 'Guadeloupe',
  'America/Martinique': 'Martinique',
  'Pacific/Noumea': 'Nouméa',
  'Pacific/Tahiti': 'Tahiti',
};

export const detectedTz = () => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Paris'; } catch { return 'Europe/Paris'; }
};
// Fuseau par défaut du serveur (.env TZ), utilisé tant que l'utilisateur n'a rien choisi.
let serverTz = 'Europe/Paris';
export const setServerTz = (tz) => {
  try {
    new Intl.DateTimeFormat('fr-FR', { timeZone: tz });
    serverTz = tz;
  } catch {}
};
export const defaultTz = () => serverTz;
/** Réglage effectif : 'auto' ou un fuseau IANA. */
export const tzSetting = () => getSettings().tz || serverTz;
export const currentTz = () => {
  const tz = tzSetting();
  return tz === 'auto' ? detectedTz() : tz;
};
export const cityOf = (tz) => CITY[tz] || tz.split('/').pop().replace(/_/g, ' ');

const fmtCache = new Map();
function fmt(tz, opts) {
  const key = tz + JSON.stringify(opts);
  if (!fmtCache.has(key)) fmtCache.set(key, new Intl.DateTimeFormat('fr-FR', { timeZone: tz, ...opts }));
  return fmtCache.get(key);
}

/** Année, mois, jour (et heures) d'un instant dans un fuseau. */
export function partsIn(ms, tz) {
  const p = {};
  for (const { type, value } of fmt(tz, { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' }).formatToParts(ms)) p[type] = Number(value);
  return p;
}

function offsetMs(ms, tz) {
  const p = partsIn(ms, tz);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}

/** Instant UTC de minuit, pour une date locale dans un fuseau. */
export function startOfDay(y, m, d, tz) {
  const guess = Date.UTC(y, m - 1, d);
  let t = guess - offsetMs(guess, tz);
  t = guess - offsetMs(t, tz);
  return t;
}

/** Les 7 jours à partir d'aujourd'hui dans le fuseau donné. */
export function weekDays(tz, now = Date.now()) {
  const p = partsIn(now, tz);
  const days = [];
  for (let i = 0; i < 7; i++) {
    const base = new Date(Date.UTC(p.year, p.month - 1, p.day + i));
    const y = base.getUTCFullYear(), m = base.getUTCMonth() + 1, d = base.getUTCDate();
    const start = startOfDay(y, m, d, tz);
    const nb = new Date(Date.UTC(y, m - 1, d + 1));
    const end = startOfDay(nb.getUTCFullYear(), nb.getUTCMonth() + 1, nb.getUTCDate(), tz);
    days.push({ key: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, start, end, index: i });
  }
  return days;
}

export const fmtTime = (ms, tz = currentTz()) => fmt(tz, { hour: '2-digit', minute: '2-digit' }).format(ms);
export const fmtWeekdayShort = (ms, tz = currentTz()) => fmt(tz, { weekday: 'short' }).format(ms);
export const fmtDayNum = (ms, tz = currentTz()) => fmt(tz, { day: 'numeric' }).format(ms);
export const fmtDayLong = (ms, tz = currentTz()) => fmt(tz, { weekday: 'long', day: 'numeric', month: 'long' }).format(ms);
export const fmtDate = (ms, tz = currentTz()) => fmt(tz, { day: 'numeric', month: 'long', year: 'numeric' }).format(ms);

/** « mardi 8 décembre à 21:00 (heure de Paris) » */
export function fmtWhen(ms, { dateOnly = false, tz = currentTz() } = {}) {
  if (dateOnly) return `le ${fmt('UTC', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(ms)}`;
  const day = relativeDay(ms, tz) || fmtDayLong(ms, tz);
  return `${day} à ${fmtTime(ms, tz)} (heure de ${cityOf(tz)})`;
}

function relativeDay(ms, tz) {
  const days = weekDays(tz);
  if (ms >= days[0].start && ms < days[0].end) return "aujourd'hui";
  if (ms >= days[1].start && ms < days[1].end) return 'demain';
  return null;
}

/** Date AniList ou TVmaze partielle : « 2027 », « 2027-04 », « 2027-04-10 ». */
export function fmtFuzzy(s) {
  if (!s) return null;
  const [y, m, d] = s.split('-').map(Number);
  if (d) return `Prévue le ${fmt('UTC', { day: 'numeric', month: 'long', year: 'numeric' }).format(Date.UTC(y, m - 1, d))}`;
  if (m) return `Prévue en ${fmt('UTC', { month: 'long', year: 'numeric' }).format(Date.UTC(y, m - 1, 1))}`;
  return `Prévue en ${y}`;
}

export function countdownParts(target, now = Date.now()) {
  let s = Math.max(0, Math.floor((target - now) / 1000));
  const d = Math.floor(s / 86400); s -= d * 86400;
  const h = Math.floor(s / 3600); s -= h * 3600;
  const m = Math.floor(s / 60); s -= m * 60;
  return { d, h, m, s, done: target <= now };
}

/** Texte court : « dans 3 j 4 h », « dans 12 min », « disponible ». */
export function countdownShort(target, now = Date.now()) {
  const c = countdownParts(target, now);
  if (c.done) return 'Disponible';
  if (c.d > 0) return `Dans ${c.d} j ${c.h} h`;
  if (c.h > 0) return `Dans ${c.h} h ${String(c.m).padStart(2, '0')}`;
  return `Dans ${c.m} min ${String(c.s).padStart(2, '0')} s`;
}

export function allTimeZones() {
  try { return Intl.supportedValuesOf('timeZone'); } catch { return QUICK_TZ.slice(1).map((t) => t.id); }
}
