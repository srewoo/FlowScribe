/** Small helpers shared by the panel's views. */
export const byId = (id) => document.getElementById(id);

/** Recorded text comes from web pages, so it is escaped before it reaches innerHTML. */
export function escapeHtml(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export const icon = (name) => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;

export function setBusy(button, isBusy) {
  button.setAttribute('aria-busy', String(isBusy));
  button.disabled = isBusy;
}

export function showFieldError(input, message) {
  const error = byId(`${input.id}Error`);
  error.textContent = message || '';
  error.hidden = !message;
  input.setAttribute('aria-invalid', String(Boolean(message)));
}

export async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) throw new Error('No active tab found.');
  return tab;
}

/** Ask the background worker; a refusal becomes an error with its reason. */
export async function request(type, data = {}) {
  const reply = await chrome.runtime.sendMessage({ type, ...data });
  if (!reply?.success) throw new Error(reply?.error || 'The extension did not answer. Reload it and try again.');
  return reply;
}

export function download(data, fileName, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = Object.assign(document.createElement('a'), { href: url, download: fileName });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
