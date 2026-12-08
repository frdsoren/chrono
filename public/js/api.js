// Appels au serveur Chrono (jamais directement aux API externes).
export async function api(path, { signal } = {}) {
  let res;
  try {
    res = await fetch(`/api${path}`, { signal, headers: { Accept: 'application/json' } });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new Error('Impossible de joindre le serveur Chrono. Vérifie ta connexion.');
  }
  let data = null;
  try { data = await res.json(); } catch {}
  if (!res.ok) throw new Error(data?.error || `Erreur ${res.status}`);
  return data;
}

export const titlePath = (item) => {
  const i = item.id.indexOf(':');
  return `/title/${item.id.slice(0, i)}/${encodeURIComponent(item.id.slice(i + 1))}`;
};
