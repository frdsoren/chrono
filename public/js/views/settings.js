// Modale « Réglages ».
import { html, raw } from '../util.js';
import { getSettings, setSettings } from '../store.js';
import { allTimeZones, detectedTz, cityOf, tzSetting, defaultTz } from '../time.js';
import { openModal } from '../modal.js';
import { enableReminders } from '../reminders.js';

const COUNTRIES = [
  ['FR', 'France'],
  ['BE', 'Belgique'],
  ['CH', 'Suisse'],
  ['CA', 'Canada'],
];

export function currentTheme() {
  return document.documentElement.classList.contains('theme-dark') ? 'dark' : 'light';
}

export function applyTheme(theme) {
  const html = document.documentElement;
  html.classList.remove('theme-light', 'theme-dark');
  html.classList.add(`theme-${theme}`);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0E1015' : '#F4F5F7');
}

export function openSettings() {
  const modal = openModal({ label: 'Réglages' });
  const { content, titleId } = modal;
  const s = getSettings();
  const tzs = allTimeZones();
  const theme = currentTheme();
  content.innerHTML = String(html`<div class="modal-pad">
    <h2 id="${titleId}" style="margin-bottom:8px">Réglages</h2>
    <div class="field">
      <span class="field-label" id="lbl-theme">Thème</span>
      <div class="pill-group" role="group" aria-labelledby="lbl-theme">
        <button type="button" class="pill" data-theme="light" aria-pressed="${theme === 'light'}">Clair</button>
        <button type="button" class="pill" data-theme="dark" aria-pressed="${theme === 'dark'}">Sombre</button>
      </div>
    </div>
    <div class="field">
      <label class="field-label" for="set-tz">Fuseau horaire</label>
      <select id="set-tz">
        <option value="auto" ${raw(tzSetting() === 'auto' ? 'selected' : '')}>Automatique, fuseau de cet appareil (${cityOf(detectedTz())})</option>
        ${tzs.map((tz) => html`<option value="${tz}" ${raw(tzSetting() === tz ? 'selected' : '')}>${tz.replace(/_/g, ' ')}${tz === defaultTz() ? ' (par défaut)' : ''}</option>`)}
      </select>
      <span class="field-help">Toutes les heures du site sont affichées dans ce fuseau.</span>
    </div>
    <div class="field">
      <label class="field-label" for="set-country">Pays pour les tops</label>
      <select id="set-country">
        ${COUNTRIES.map(([c, n]) => html`<option value="${c}" ${raw((s.country || 'FR') === c ? 'selected' : '')}>${n}</option>`)}
      </select>
    </div>
    <div class="field">
      <div class="switch-row">
        <div>
          <span class="field-label" id="lbl-rem">Rappels 15 min avant</span>
          <p class="field-help" id="help-rem">Une notification du navigateur avant chaque épisode pour lequel tu as demandé un rappel, tant que l'onglet Chrono reste ouvert.</p>
        </div>
        <button type="button" class="switch" role="switch" aria-checked="${!!s.reminders}" aria-labelledby="lbl-rem" aria-describedby="help-rem" data-rem></button>
      </div>
      <p class="field-help" data-rem-msg role="status"></p>
    </div>
    <p class="note">Ta liste et tes réglages restent dans ce navigateur. Aucun compte nécessaire.</p>
  </div>`);
  modal.dialog.removeAttribute('aria-label');

  content.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-theme]');
    if (t) {
      setSettings({ theme: t.dataset.theme });
      applyTheme(t.dataset.theme);
      content.querySelectorAll('[data-theme]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.theme === t.dataset.theme)));
      return;
    }
    const sw = e.target.closest('[data-rem]');
    if (sw) {
      const msg = content.querySelector('[data-rem-msg]');
      if (getSettings().reminders) {
        setSettings({ reminders: false });
        msg.textContent = '';
      } else {
        const ok = await enableReminders();
        msg.textContent = ok ? '' : "Les notifications sont bloquées par le navigateur. Autorise-les dans les réglages du site, puis réessaie.";
      }
      sw.setAttribute('aria-checked', String(!!getSettings().reminders));
    }
  });
  content.querySelector('#set-tz').addEventListener('change', (e) => setSettings({ tz: e.target.value }));
  content.querySelector('#set-country').addEventListener('change', (e) => setSettings({ country: e.target.value }));
}
