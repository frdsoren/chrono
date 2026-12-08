// Rappels 15 min avant, avec l'API Notification (tant que l'onglet est ouvert).
import { getList, getSettings, setSettings, wantsReminder, wasNotified, markNotified } from './store.js';
import { episodeLabel } from './util.js';
import { fmtTime } from './time.js';

const LEAD = 15 * 60 * 1000;

export async function enableReminders() {
  if (!('Notification' in window)) return false;
  let perm = Notification.permission;
  if (perm === 'default') perm = await Notification.requestPermission();
  if (perm !== 'granted') {
    setSettings({ reminders: false });
    return false;
  }
  setSettings({ reminders: true });
  return true;
}

function check() {
  const s = getSettings();
  if (!s.reminders || !('Notification' in window) || Notification.permission !== 'granted') return;
  const now = Date.now();
  for (const item of getList()) {
    const at = item.next?.airingAt;
    if (!at || item.next.dateOnly || !wantsReminder(item.id)) continue;
    if (now < at - LEAD || now > at + 5 * 60 * 1000) continue;
    const key = `${item.id}@${at}`;
    if (wasNotified(key)) continue;
    markNotified(key);
    const ep = episodeLabel(item.next);
    try {
      const n = new Notification(`${item.title} : bientôt disponible`, {
        body: `${ep ? ep + ' · ' : ''}à ${fmtTime(at)}${item.platforms?.[0] ? ` sur ${item.platforms[0].name}` : ''}`,
        icon: '/icons/logo.svg',
        tag: key,
      });
      n.onclick = () => window.focus();
    } catch {}
  }
}

export function startReminders() {
  check();
  setInterval(check, 20 * 1000);
}
