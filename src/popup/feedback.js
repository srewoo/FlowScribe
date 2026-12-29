/**
 * Confirmation dialog and toast. Native <dialog> supplies the focus trap, Esc
 * handling and focus return, and works in the in-page panel, where Chrome
 * blocks window.confirm() because the iframe is cross-origin.
 */

const TOAST_MS = 4000;
const UNDO_TOAST_MS = 8000;
const TOAST_ICONS = { success: '#i-check', error: '#i-error', info: '#i-info' };

/** Resolves true only when the user presses the confirm button. */
export function confirmDialog({ title, message, confirmLabel, danger = false }) {
  const dialog = document.getElementById('confirmModal');
  const accept = document.getElementById('confirmAcceptBtn');
  document.getElementById('confirmTitle').textContent = title;
  document.getElementById('confirmMessage').textContent = message;
  accept.textContent = confirmLabel;
  accept.className = `btn ${danger ? 'btn-danger' : 'btn-primary'}`;

  return new Promise((resolve) => {
    dialog.returnValue = '';
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), { once: true });
    dialog.showModal();
  });
}

let toastTimer = null;

export function hideToast() {
  clearTimeout(toastTimer);
  document.getElementById('toast').hidden = true;
}

/** @param {{label: string, run: Function}} [action] optional button, such as Undo */
export function showToast(message, type = 'info', action = null) {
  const toast = document.getElementById('toast');
  const button = document.getElementById('toastActionBtn');

  // An open modal makes everything outside it inert, so the toast moves inside.
  const host = [...document.querySelectorAll('dialog[open]')].pop() || document.body;
  if (toast.parentElement !== host) host.append(toast);

  toast.className = `toast ${type}`;
  document.getElementById('toastIcon').setAttribute('href', TOAST_ICONS[type] || TOAST_ICONS.info);
  toast.hidden = false;
  document.getElementById('toastMessage').textContent = message;

  button.hidden = !action;
  button.textContent = action?.label || '';
  button.onclick = action ? () => { hideToast(); action.run(); } : null;

  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, action ? UNDO_TOAST_MS : TOAST_MS);
}
