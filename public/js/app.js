// Point d'entrée du front.
import { hydrateIcons, icon } from './icons.js';
import { getSettings, setSettings, on } from './store.js';
import { setServerTz } from './time.js';
import { startTicker } from './ticker.js';
import { setFicheOpener } from './components.js';
import { openFiche } from './views/fiche.js';
import { openSearch } from './views/search.js';
import { openSettings, applyTheme, currentTheme } from './views/settings.js';
import { initHero } from './views/hero.js';
import { initCalendar } from './views/calendar.js';
import { initSeasons } from './views/seasons.js';
import { initTop } from './views/top.js';
import { startReminders } from './reminders.js';

hydrateIcons();

document.addEventListener(
  'error',
  (e) => {
    const el = e.target;
    if (!(el instanceof HTMLImageElement) || el.dataset.failed) return;
    el.dataset.failed = '1';
    const ph = document.createElement('div');
    ph.className = `${el.className} poster-fallback`;
    ph.setAttribute('aria-hidden', 'true');
    ph.innerHTML = icon('film');
    el.replaceWith(ph);
  },
  true,
);
setFicheOpener(openFiche);

// Pays par défaut fourni par le serveur (.env), si l'utilisateur n'a rien choisi.
fetch('/api/health')
  .then((r) => r.json())
  .then((h) => {
    if (h?.defaults?.tz && h.defaults.tz !== 'Europe/Paris') {
      setServerTz(h.defaults.tz);
      setSettings({});
    }
    if (!getSettings().country && h?.defaults?.country && h.defaults.country !== 'FR') setSettings({ country: h.defaults.country });
  })
  .catch(() => {});

// Thème : suit le système tant que l'utilisateur n'a rien choisi.
const themeBtn = document.getElementById('btn-theme');
function syncThemeButton() {
  const dark = currentTheme() === 'dark';
  themeBtn.innerHTML = icon(dark ? 'sun' : 'moon');
  themeBtn.setAttribute('aria-label', dark ? 'Passer au thème clair' : 'Passer au thème sombre');
}
themeBtn.addEventListener('click', () => {
  const next = currentTheme() === 'dark' ? 'light' : 'dark';
  setSettings({ theme: next });
  applyTheme(next);
});
on('settings', syncThemeButton);
window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', (e) => {
  if (!getSettings().theme) {
    applyTheme(e.matches ? 'dark' : 'light');
    syncThemeButton();
  }
});
syncThemeButton();

document.getElementById('btn-search').addEventListener('click', openSearch);
document.getElementById('btn-settings').addEventListener('click', openSettings);
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-action="search"]')) openSearch();
});
document.addEventListener('keydown', (e) => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
  if (!typing && (e.key === '/' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k'))) {
    e.preventDefault();
    openSearch();
  }
});

// Menu replié sur téléphone.
const menuBtn = document.getElementById('btn-menu');
const nav = document.getElementById('mainnav');
menuBtn.addEventListener('click', () => {
  const open = !nav.classList.contains('open');
  nav.classList.toggle('open', open);
  menuBtn.setAttribute('aria-expanded', String(open));
  menuBtn.setAttribute('aria-label', open ? 'Fermer le menu' : 'Ouvrir le menu');
});
nav.addEventListener('click', (e) => {
  if (e.target.closest('a')) {
    nav.classList.remove('open');
    menuBtn.setAttribute('aria-expanded', 'false');
  }
});

startTicker();
initHero();
initCalendar();
initSeasons();
initTop();
startReminders();
