// Cache mémoire + disque, avec durée de vie par entrée et repli sur la
// donnée périmée si la source externe tombe en panne.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';

export const TTL = {
  search: 60 * 60 * 1000, // 1 h
  title: 6 * 60 * 60 * 1000, // 6 h
  schedule: 30 * 60 * 1000, // 30 min
  top: 24 * 60 * 60 * 1000, // 24 h
  wiki: 7 * 24 * 60 * 60 * 1000, // 7 jours
};

const DATA_DIR = process.env.DATA_DIR || path.resolve(process.cwd(), 'data');
const CACHE_DIR = path.join(DATA_DIR, 'cache');
const MAX_MEMORY_ENTRIES = 2000;

const memory = new Map();
const inflight = new Map();
let diskOk = true;

// À incrémenter quand la forme des données en cache change : les anciennes entrées sont ignorées.
const CACHE_VERSION = 'v2';

const fileFor = (key) => path.join(CACHE_DIR, createHash('sha1').update(key).digest('hex') + '.json');

async function readEntry(key) {
  if (memory.has(key)) return memory.get(key);
  if (!diskOk) return null;
  try {
    const entry = JSON.parse(await readFile(fileFor(key), 'utf8'));
    remember(key, entry);
    return entry;
  } catch {
    return null;
  }
}

function remember(key, entry) {
  memory.delete(key);
  memory.set(key, entry);
  if (memory.size > MAX_MEMORY_ENTRIES) memory.delete(memory.keys().next().value);
}

async function writeEntry(key, entry) {
  remember(key, entry);
  if (!diskOk) return;
  try {
    await mkdir(CACHE_DIR, { recursive: true });
    const file = fileFor(key);
    const tmp = `${file}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(entry));
    await rename(tmp, file);
  } catch (err) {
    diskOk = false;
    console.warn(`[cache] écriture disque impossible (${err.code || err.message}), cache en mémoire seulement`);
  }
}

/**
 * Renvoie la valeur en cache si elle est fraîche, sinon appelle loader().
 * Si loader() échoue et qu'une valeur périmée existe, elle est renvoyée.
 * Les appels simultanés pour la même clé partagent une seule requête.
 */
export async function cached(rawKey, ttl, loader) {
  const key = `${CACHE_VERSION}:${rawKey}`;
  const entry = await readEntry(key);
  const now = Date.now();
  if (entry && entry.expires > now) return entry.value;
  if (inflight.has(key)) return inflight.get(key);

  const p = (async () => {
    try {
      const value = await loader();
      await writeEntry(key, { expires: Date.now() + ttl, value });
      return value;
    } catch (err) {
      if (entry) {
        console.warn(`[cache] ${key} : source indisponible, donnée périmée servie (${err.message})`);
        return entry.value;
      }
      throw err;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, p);
  return p;
}

export function cacheInfo() {
  return { memoryEntries: memory.size, disk: diskOk, dir: CACHE_DIR };
}

export { DATA_DIR };
