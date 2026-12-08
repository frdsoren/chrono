import { AsyncLocalStorage } from 'node:async_hooks';

// Client HTTP : délai maximal, User-Agent, limiteur par source et gestion des 429.
export const USER_AGENT = 'Chrono/1.0 (application auto-hébergée)';

export class UpstreamError extends Error {
  constructor(source, message, status) {
    super(message);
    this.source = source;
    this.status = status;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Les tâches de fond (préchauffage) passent après les requêtes des visiteurs. */
export const background = new AsyncLocalStorage();
export const inBackground = (fn) => background.run(true, fn);

/**
 * File d'attente : au plus une requête toutes les `minInterval` ms, avec deux
 * priorités. En cas de 429, toute la file attend le délai Retry-After.
 */
export class Limiter {
  constructor(name, minInterval) {
    this.name = name;
    this.minInterval = minInterval;
    this.next = 0;
    this.high = [];
    this.low = [];
    this.running = false;
  }

  schedule(fn) {
    return new Promise((resolve, reject) => {
      (background.getStore() ? this.low : this.high).push({ fn, resolve, reject });
      this.pump();
    });
  }

  async pump() {
    if (this.running) return;
    this.running = true;
    while (this.high.length || this.low.length) {
      let wait;
      while ((wait = this.next - Date.now()) > 0) await sleep(wait);
      const job = this.high.shift() || this.low.shift();
      this.next = Date.now() + this.minInterval;
      job.fn().then(job.resolve, job.reject);
    }
    this.running = false;
  }

  pause(ms) {
    this.next = Math.max(this.next, Date.now() + ms);
  }
}

export const limiters = {
  anilist: new Limiter('anilist', 2100), // ~28 req/min
  tvmaze: new Limiter('tvmaze', 550), // ~18 req/10 s
  wikipedia: new Limiter('wikipedia', 800),
  netflix: new Limiter('netflix', 1000),
  wikidata: new Limiter('wikidata', 1000),
};

function retryAfterMs(res) {
  const h = res.headers.get('retry-after');
  if (!h) return 10_000;
  const s = Number(h);
  if (Number.isFinite(s)) return Math.min(s * 1000 + 250, 90_000);
  const d = Date.parse(h);
  return Number.isFinite(d) ? Math.max(1000, Math.min(d - Date.now(), 90_000)) : 10_000;
}

/**
 * Requête vers une source externe. `as` vaut 'json' (défaut) ou 'text'.
 * Renvoie null sur un 404 si `allow404` est vrai.
 */
export async function request(source, url, { method = 'GET', headers = {}, body, as = 'json', timeout = 15_000, allow404 = false, retries = 2 } = {}) {
  const limiter = limiters[source];
  for (let attempt = 0; ; attempt++) {
    const exec = () =>
      fetch(url, {
        method,
        body,
        headers: { 'User-Agent': USER_AGENT, Accept: as === 'json' ? 'application/json' : '*/*', ...headers },
        signal: AbortSignal.timeout(timeout),
      });
    let res;
    try {
      res = limiter ? await limiter.schedule(exec) : await exec();
    } catch (err) {
      if (attempt < retries) {
        await sleep(800 * (attempt + 1));
        continue;
      }
      throw new UpstreamError(source, `${source} injoignable (${err.name === 'TimeoutError' ? 'délai dépassé' : err.message})`);
    }
    if (res.status === 429 && attempt < retries) {
      const ms = retryAfterMs(res);
      console.warn(`[${source}] 429, nouvelle tentative dans ${Math.round(ms / 1000)} s`);
      limiter?.pause(ms);
      if (!limiter) await sleep(ms);
      continue;
    }
    if (res.status >= 500 && attempt < retries) {
      await sleep(1000 * (attempt + 1));
      continue;
    }
    if (res.status === 404 && allow404) return null;
    if (!res.ok) throw new UpstreamError(source, `${source} a répondu ${res.status}`, res.status);
    return as === 'json' ? res.json() : res.text();
  }
}
