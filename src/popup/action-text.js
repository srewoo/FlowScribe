/**
 * action-text.js: recorded actions and locators in words. No DOM, no chrome APIs.
 */
import { upgradeAction } from '../generators/legacy-actions.js';
import { describeStep, KINDS } from '../generators/steps.js';

export function formatUrl(url) {
  if (!url) return 'Unknown URL';
  try {
    const { host, pathname } = new URL(url);
    return `${host}${pathname === '/' ? '' : pathname}`;
  } catch {
    return url;
  }
}

export function describeAction(recorded) {
  const action = upgradeAction(recorded);
  if (!action) return 'Submit the form';
  if (action.type === 'navigation') return `Go to ${formatUrl(action.url)}`;
  if (action.type === 'dialog') {
    const { kind, message, accepted } = action.dialog;
    return `${kind === 'alert' ? 'Close' : accepted ? 'Accept' : 'Dismiss'} the dialog "${message}"`;
  }
  const kind = KINDS[action.type];
  return kind ? describeStep({ ...action, kind }).replace(/\s+/g, ' ') : action.type;
}

export function describeLocator(locator) {
  switch (locator.by) {
    case 'testid': return `Test ID: ${locator.value}`;
    case 'role': return `Role: ${locator.role} "${locator.name}"`;
    case 'label': return `Label: "${locator.value}"`;
    case 'placeholder': return `Placeholder: "${locator.value}"`;
    case 'text': return `Text: "${locator.value}"`;
    case 'within': return `Row with "${locator.text}": ${describeLocator(locator.inner)}`;
    default: return `CSS: ${locator.value}`;
  }
}

/** Fields a person can change on a recorded action. */
export function editableFields(action) {
  const locators = action.target?.locators?.length > 1;
  return {
    locator: locators,
    value: (action.type === 'input' && !action.sensitive) || action.type === 'expectText',
    url: action.type === 'navigation',
    key: action.type === 'press',
    checked: action.type === 'check'
  };
}

/** The edited copy: the chosen locator moves to the front, which every generator prefers. */
export function applyEdit(action, { locatorIndex, value, url, key, checked }) {
  const edited = { ...action };
  if (value !== undefined) edited.value = value;
  if (url !== undefined) edited.url = url;
  if (key !== undefined) edited.key = key;
  if (checked !== undefined) edited.checked = checked;
  if (locatorIndex > 0) {
    const locators = [...action.target.locators];
    locators.unshift(...locators.splice(locatorIndex, 1));
    edited.target = { ...action.target, locators };
  }
  return edited;
}

/** Put an action after `position` others. It takes its neighbour's page and time, which later steps rely on. */
export function placeAt(actions, action, position) {
  const others = actions.filter(({ id }) => id !== action.id);
  const before = others[position - 1];
  const isMoved = actions.findIndex(({ id }) => id === action.id) !== position;
  const placed = isMoved && before
    ? { ...action, timestamp: before.timestamp + 1, tabId: before.tabId, ...(action.type !== 'navigation' && { url: before.url }) }
    : action;
  return [...others.slice(0, position), placed, ...others.slice(position)];
}
