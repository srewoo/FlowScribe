/**
 * element-info.js: what an element is to the user (control kind, role, name).
 * Shared by the recorder, the locator builder and replay.
 */

const INTERACTIVE = [
  'button', 'a[href]', 'input', 'select', 'textarea', 'option', 'label', 'summary',
  ...['button', 'link', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'tab', 'checkbox', 'radio',
    'switch', 'combobox', 'treeitem'].map(role => `[role="${role}"]`),
  '[contenteditable=""]', '[contenteditable="true"]', '[contenteditable="plaintext-only"]'
].join(',');

const NOT_TEXT_INPUTS = new Set(['checkbox', 'radio', 'file', 'button', 'submit', 'reset', 'image', 'hidden']);
const NAME_FROM_CONTENT = new Set([
  'button', 'link', 'heading', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'tab', 'checkbox', 'radio',
  'switch', 'treeitem', 'cell'
]);
const INPUT_ROLES = {
  button: 'button', submit: 'button', reset: 'button', image: 'button', checkbox: 'checkbox', radio: 'radio',
  number: 'spinbutton', range: 'slider', search: 'searchbox', text: 'textbox', email: 'textbox', tel: 'textbox', url: 'textbox'
};
const TAG_ROLES = {
  BUTTON: 'button', TEXTAREA: 'textbox', OPTION: 'option',
  H1: 'heading', H2: 'heading', H3: 'heading', H4: 'heading', H5: 'heading', H6: 'heading'
};

export const collapse = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();

/** The element under the pointer, looking inside open shadow roots. */
export function eventElement(event) {
  const inner = event.composedPath?.()[0] || event.target;
  return inner?.nodeType === 1 ? inner : inner?.parentElement || null;
}

/** The control the user meant: the button, not the icon or span inside it. */
export function resolveTarget(element) {
  const control = element.closest(INTERACTIVE);
  if (control) return control.isContentEditable ? editingHost(control) : control;
  return element.ownerSVGElement || element;
}

function editingHost(element) {
  let host = element;
  while (host.parentElement?.isContentEditable) host = host.parentElement;
  return host;
}

export function controlKind(element) {
  if (element.isContentEditable) return 'editable';
  const type = (element.type || '').toLowerCase();
  switch (element.tagName) {
    case 'SELECT': return 'select';
    case 'TEXTAREA': return 'text';
    case 'INPUT':
      if (['checkbox', 'radio', 'file'].includes(type)) return type;
      return NOT_TEXT_INPUTS.has(type) ? 'button' : 'text';
    default: return 'other';
  }
}

export function getRole(element) {
  const explicit = (element.getAttribute('role') || '').trim().split(/\s+/)[0];
  if (explicit) return explicit;
  if (element.tagName === 'A') return element.hasAttribute('href') ? 'link' : null;
  if (element.tagName === 'SELECT') return element.multiple || element.size > 1 ? 'listbox' : 'combobox';
  if (element.tagName === 'IMG') return element.getAttribute('alt') ? 'img' : null;
  if (element.tagName === 'INPUT') {
    const role = INPUT_ROLES[element.type] || null;
    return element.hasAttribute('list') && role === 'textbox' ? 'combobox' : role;
  }
  return TAG_ROLES[element.tagName] || null;
}

export function isVisible(element) {
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 && getComputedStyle(element).visibility === 'visible';
}

/** Text of a label, or '' when it wraps controls whose text would leak in. */
export function labelText(label) {
  return label.querySelector('select, textarea, button') ? '' : collapse(label.textContent);
}

export function labelsOf(element) {
  return Array.from(element.labels || []).map(labelText).filter(Boolean);
}

/** Name from children, or null when it cannot be predicted reliably. */
function nameFromContent(element) {
  let text = '';
  for (const node of element.childNodes) {
    if (node.nodeType === 3) { text += node.nodeValue; continue; }
    if (node.nodeType !== 1 || node.getAttribute('aria-hidden') === 'true') continue;
    if (['SCRIPT', 'STYLE'].includes(node.tagName)) continue;
    if (node.matches('input, select, textarea')) return null;
    const style = getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    const part = node.getAttribute('aria-label') || node.getAttribute('alt')
      || (node.tagName.toLowerCase() === 'svg' ? node.querySelector('title')?.textContent || '' : nameFromContent(node));
    if (part === null) return null;
    text += style.display === 'inline' ? part : ` ${part} `;
  }
  // Generated content becomes part of the accessible name; icon fonts make it unreadable.
  const generated = ['::before', '::after'].some(pseudo => /^["'].*[^\s"']/.test(getComputedStyle(element, pseudo).content));
  return generated ? null : text;
}

/** Accessible name as Playwright computes it, or '' when unknown. */
export function accessibleName(element) {
  const root = element.getRootNode();
  const labelledBy = (element.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean)
    .map(id => root.getElementById?.(id)?.textContent);
  if (labelledBy.some(Boolean)) return collapse(labelledBy.join(' '));
  if (element.getAttribute('aria-label')?.trim()) return collapse(element.getAttribute('aria-label'));
  if (element.tagName === 'INPUT' && ['button', 'submit', 'reset'].includes(element.type)) {
    return collapse(element.value || { submit: 'Submit', reset: 'Reset' }[element.type]);
  }
  if (element.labels?.length) return labelsOf(element).join(' ');
  if (element.getAttribute('alt')) return collapse(element.getAttribute('alt'));
  if (NAME_FROM_CONTENT.has(getRole(element))) {
    const content = nameFromContent(element);
    if (content === null) return '';
    if (collapse(content)) return collapse(content);
  }
  return collapse(element.getAttribute('title') || element.getAttribute('placeholder'));
}

/** What to call the element in step titles. Never used to find it. */
export function displayName(element) {
  const name = accessibleName(element);
  if (name) return name;
  const label = element.labels?.[0];
  if (label) {
    const copy = label.cloneNode(true);
    copy.querySelectorAll('select, textarea, button, input').forEach(control => control.remove());
    if (collapse(copy.textContent)) return collapse(copy.textContent);
  }
  return element.matches('select, textarea') ? collapse(element.getAttribute('name')) : collapse(element.innerText ?? element.textContent);
}

// ----- Sensitive fields -----

const SECRET_WORDS = new Set([
  'pass', 'password', 'passwd', 'pwd', 'passcode', 'passphrase', 'secret', 'token', 'otp', 'totp', 'mfa',
  'cvv', 'cvc', 'csc', 'ssn', 'pin', 'apikey', 'iban', 'cardnumber', 'ccnumber', 'creditcard'
]);
const SECRET_PAIRS = /\b(card (number|num|no)|cc (number|num)|credit card|debit card|api key|security code|one time code|social security)\b/;

/** Compares whole words, so "shipping" does not count as "pin". */
export function isSecretName(text) {
  const words = String(text || '').replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/).filter(Boolean);
  return words.some(word => SECRET_WORDS.has(word) || word.includes('password')) || SECRET_PAIRS.test(words.join(' '));
}

export function isSensitive(element) {
  if (element.type === 'password') return true;
  const autocomplete = element.getAttribute('autocomplete') || '';
  if (/password|one-time-code|cc-(number|csc|exp)/.test(autocomplete)) return true;
  return [element.getAttribute('name'), element.id, element.getAttribute('aria-label'), element.getAttribute('placeholder'),
    ...labelsOf(element)].some(isSecretName);
}
