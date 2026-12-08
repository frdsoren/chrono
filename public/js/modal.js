// Modales accessibles : role="dialog", aria-modal, focus retenu, Échap et clic sur le fond.
import { icon } from './icons.js';

const stack = [];
let uid = 0;

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function openModal({ label, className = '', onClose } = {}) {
  const id = `modal-${++uid}`;
  const opener = document.activeElement;
  const backdrop = document.createElement('div');
  backdrop.className = 'backdrop';
  backdrop.innerHTML = `
    <div class="modal ${className}" role="dialog" aria-modal="true" aria-labelledby="${id}-title" tabindex="-1">
      <button class="modal-close" type="button" aria-label="Fermer">${icon('close')}</button>
      <div class="modal-content"></div>
    </div>`;
  const dialog = backdrop.firstElementChild;
  const content = dialog.querySelector('.modal-content');
  const titleId = `${id}-title`;

  const close = () => {
    const i = stack.indexOf(entry);
    if (i === -1) return;
    stack.splice(i, 1);
    backdrop.remove();
    if (!stack.length) document.body.classList.remove('modal-open');
    stack.forEach((m, k) => (m.backdrop.inert = k < stack.length - 1));
    onClose?.();
    if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
  };

  backdrop.addEventListener('mousedown', (e) => {
    if (e.target === backdrop) backdrop.dataset.down = '1';
  });
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop && backdrop.dataset.down) close();
    delete backdrop.dataset.down;
  });
  dialog.querySelector('.modal-close').addEventListener('click', close);

  const entry = { backdrop, dialog, close };
  for (const m of stack) m.backdrop.inert = true;
  stack.push(entry);
  document.getElementById('modals').appendChild(backdrop);
  document.body.classList.add('modal-open');
  // Titre accessible par défaut, remplacé si le contenu a un élément #titleId.
  dialog.setAttribute('aria-label', label || 'Fenêtre');
  requestAnimationFrame(() => {
    if (!dialog.contains(document.activeElement)) dialog.focus();
  });
  return { content, close, titleId, dialog };
}

/** Une fois le titre rendu, relie la modale à lui. */
export function linkTitle(modal) {
  if (modal.dialog.querySelector(`#${modal.titleId}`)) modal.dialog.removeAttribute('aria-label');
  else modal.dialog.removeAttribute('aria-labelledby');
}

document.addEventListener('keydown', (e) => {
  const top = stack.at(-1);
  if (!top) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    top.close();
    return;
  }
  if (e.key === 'Tab') {
    const items = [...top.dialog.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
    if (!items.length) {
      e.preventDefault();
      top.dialog.focus();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === top.dialog)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }
});

export const closeAll = () => [...stack].reverse().forEach((m) => m.close());
