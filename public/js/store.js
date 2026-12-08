// « Ma liste » et réglages, enregistrés dans le localStorage.
const KEY_SETTINGS = 'chrono:settings';
const KEY_LIST = 'chrono:list';
const KEY_NOTIFIED = 'chrono:notified';

const listeners = new Map();
export function on(evt, fn) {
  if (!listeners.has(evt)) listeners.set(evt, new Set());
  listeners.get(evt).add(fn);
  return () => listeners.get(evt).delete(fn);
}
function emit(evt, data) {
  for (const fn of listeners.get(evt) || []) {
    try { fn(data); } catch (e) { console.error(e); }
  }
}

function load(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    return v ?? fallback;
  } catch {
    return fallback;
  }
}
function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
}

const DEFAULTS = { v: 2, theme: null, tz: null, country: null, reminders: false, remind: [], kind: 'all' };
const stored = load(KEY_SETTINGS, {});
// v1 enregistrait « auto » par défaut : on revient au fuseau du serveur.
if (!stored.v && stored.tz === 'auto') stored.tz = null;
let settings = { ...DEFAULTS, ...stored, v: 2 };
let list = load(KEY_LIST, []);
if (!Array.isArray(list)) list = [];

export const getSettings = () => settings;
export function setSettings(patch) {
  settings = { ...settings, ...patch };
  save(KEY_SETTINGS, settings);
  emit('settings', settings);
}

export const getList = () => list;
export const inList = (id) => list.some((x) => x.id === id);

/** Copie réduite d'un titre, assez pour l'afficher sans réseau. */
function snapshot(item) {
  const { id, source, sourceId, kind, isMovie, title, poster, color, platforms, next, newSeason, status } = item;
  return { id, source, sourceId, kind, isMovie, title, poster, color, platforms, next, newSeason, status };
}

export function addToList(item) {
  if (!item?.id || inList(item.id)) return;
  list = [...list, { ...snapshot(item), addedAt: Date.now() }];
  save(KEY_LIST, list);
  emit('list', list);
}
export function removeFromList(id) {
  list = list.filter((x) => x.id !== id);
  save(KEY_LIST, list);
  setRemind(id, false);
  emit('list', list);
}
export function toggleList(item) {
  if (inList(item.id)) removeFromList(item.id);
  else addToList(item);
  return inList(item.id);
}
/** Met à jour les copies locales avec des données fraîches (sans réémettre si rien ne change). */
export function refreshList(items) {
  const byId = new Map(items.map((i) => [i.id, i]));
  let changed = false;
  list = list.map((x) => {
    const fresh = byId.get(x.id);
    if (!fresh) return x;
    const next = { ...x, ...snapshot(fresh) };
    if (JSON.stringify(next) !== JSON.stringify(x)) changed = true;
    return next;
  });
  if (changed) save(KEY_LIST, list);
}

export const wantsReminder = (id) => settings.remind.includes(id);
export function setRemind(id, on) {
  const set = new Set(settings.remind);
  if (on) set.add(id);
  else set.delete(id);
  setSettings({ remind: [...set] });
}

export function wasNotified(key) {
  return load(KEY_NOTIFIED, []).includes(key);
}
export function markNotified(key) {
  const arr = load(KEY_NOTIFIED, []);
  arr.push(key);
  save(KEY_NOTIFIED, arr.slice(-200));
}
