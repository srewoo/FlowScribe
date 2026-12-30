/**
 * legacy-actions.js: recordings saved before version 5.1 stored raw events.
 * Converts them so history entries can still produce a script.
 */

const quote = (value) => `"${String(value).replace(/["\\]/g, '\\$&')}"`;

function toLocators(element) {
  const attributes = { ...element.attributes, ...element.testAttributes };
  const tag = element.tagName.toLowerCase();
  const locators = ['data-testid', 'data-test', 'data-cy', 'data-qa']
    .filter(attr => attributes[attr]).map(attr => ({ by: 'testid', attr, value: attributes[attr] }));
  if (element.id) locators.push({ by: 'css', value: `[id=${quote(element.id)}]` });
  if (element.name) locators.push({ by: 'css', value: `${tag}[name=${quote(element.name)}]` });
  if (attributes['aria-label']) locators.push({ by: 'css', value: `${tag}[aria-label=${quote(attributes['aria-label'])}]` });
  if (element.placeholder) locators.push({ by: 'placeholder', value: element.placeholder });
  const text = (element.textContent || '').replace(/\s+/g, ' ').trim();
  if (['button', 'a'].includes(tag) && text && text.length < 80) locators.push({ by: 'text', tag, value: text });
  locators.push({ by: 'css', value: element.cssSelector || tag });
  return locators;
}

export function upgradeAction(action) {
  const element = action.element;
  if (!element?.tagName) return { ...action, type: action.type === 'navigate' ? 'navigation' : action.type };
  const inputType = element.type || '';
  const target = {
    kind: { checkbox: 'checkbox', radio: 'radio', file: 'file', 'select-one': 'select', 'select-multiple': 'select' }[inputType] || 'other',
    tag: element.tagName.toLowerCase(),
    type: inputType,
    role: null,
    name: (element.attributes?.['aria-label'] || element.placeholder || element.name || element.textContent || '').trim().slice(0, 80),
    field: element.name || element.id || '',
    locators: toLocators(element),
    shadow: []
  };
  const { element: _, ...base } = action;
  const upgraded = { ...base, target, frame: [] };
  const sensitive = action.value === '***MASKED***';

  if (action.type === 'keydown') return { ...upgraded, type: 'press' };
  if (action.type === 'submit') return null; // caused by the click or Enter before it
  if (action.type === 'click' && ['checkbox', 'radio', 'select'].includes(target.kind)) {
    // Old recordings did not store the checked state; a click switches it either way.
    return target.kind === 'select' ? null : upgraded;
  }
  if (action.type === 'input' || action.type === 'change') {
    if (target.kind === 'checkbox' || target.kind === 'radio') return null;
    if (target.kind === 'select') return { ...upgraded, type: 'select', values: [action.value], labels: [] };
    if (target.kind === 'file') return { ...upgraded, type: 'upload', files: [String(action.value).split(/[\\/]/).pop()] };
    return { ...upgraded, type: 'input', ...(sensitive && { sensitive }) };
  }
  return upgraded;
}

const SAVED_TWICE_MS = 20; // far below the fastest double-click or key repeat
const pageOf = (url) => { const { origin, pathname } = new URL(url); return origin + pathname; };

/** Earlier versions could load the recorder twice in a page, which saved every event twice. */
const isSavedTwice = (action, last) => !!action.element && !!last?.element && action.type === last.type
  && action.timestamp - last.timestamp < SAVED_TWICE_MS && JSON.stringify(action.element) === JSON.stringify(last.element);

/** Earlier versions could also miss a page change; the address saved with each event still shows it. */
export function upgradeActions(recorded) {
  const actions = recorded.filter((action, i) => !isSavedTwice(action, recorded[i - 1]));
  return actions.flatMap((action, i) => {
    const last = actions[i - 1];
    const isMissedPage = action.element && last?.element && action.url && last.url && pageOf(action.url) !== pageOf(last.url)
      && actions[i + 1]?.type !== 'navigation';
    const upgraded = upgradeAction(action);
    return [
      ...(isMissedPage ? [{ id: `${action.id}-page`, type: 'navigation', url: action.url, timestamp: last.timestamp + 1 }] : []),
      ...(upgraded ? [upgraded] : [])
    ];
  });
}
