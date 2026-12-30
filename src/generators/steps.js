/**
 * steps.js: turns recorded actions into the steps a test should perform. All
 * frameworks are generated from this one list, so a fix here fixes every one.
 */
import { upgradeActions } from './legacy-actions.js';

const CAUSE_MS = 5000; // a page change this soon after a step was caused by it
const RESPONSE_MS = 3000;
const PASSIVE = new Set(['expectText', 'hover', 'scroll']);
const CAN_NAVIGATE = new Set(['click', 'dblclick', 'press', 'select', 'check']);

const targetKey = ({ target, tabId, frame }) => (target
  ? JSON.stringify([tabId, frame, target.shadow, target.locators[target.locators.length - 1]]) : '');
const sameTarget = (a, b) => !!a?.target && !!b?.target && targetKey(a) === targetKey(b);

/** Path as a pattern: ids change between runs, the rest should not. Not escaped for "/". */
export function pathPattern(url) {
  const { pathname } = new URL(url);
  return pathname.split('/').map(part => {
    if (/^\d+$/.test(part)) return '\\d+';
    if (/^[0-9a-f-]{16,}$/i.test(part) || (/\d/.test(part) && /^[\w-]{16,}$/.test(part) && !/^[a-z]+(-[a-z0-9]+)+$/.test(part))) return '[^/]+';
    return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }).join('/');
}

export function urlPattern(url) {
  const pattern = pathPattern(url);
  return `${pattern === '/' ? '^https?://[^/]+/' : pattern}(?:[?#]|$)`;
}

/** Drop what other steps already imply: focus clicks, repeated typing, Enter inside text. */
function clean(actions) {
  const out = [];
  actions.forEach((action, index) => {
    const last = out[out.length - 1];
    const next = actions[index + 1];
    if (action.type === 'input' && last?.type === 'input' && sameTarget(action, last)) {
      out[out.length - 1] = { ...last, value: action.value };
      return;
    }
    if (action.type === 'input' && last?.type === 'press' && sameTarget(action, last) && /\n/.test(action.value)) {
      out.pop(); // the line break is part of the text
      const previous = out[out.length - 1];
      if (previous?.type === 'input' && sameTarget(action, previous)) out.pop();
    }
    if (action.type === 'input' && last?.type === 'click' && sameTarget(action, last)) out.pop();
    if (action.type === 'dblclick') {
      for (let i = 0; i < 2 && out[out.length - 1]?.type === 'click' && sameTarget(action, out[out.length - 1]); i++) out.pop();
    }
    if (action.type === 'upload' && last?.type === 'click' && last.openedFileChooser) out.pop();
    if (action.type === 'press' && /Tab$/.test(action.key) && next && next.type !== 'press') return; // the next step moves focus itself
    if (action.type === 'press' && last?.type === 'press' && action.key === 'Tab' && !next) return;
    if (action.type === 'navigation' && !action.viaHistory && last?.type === 'navigation' && last.tabId === action.tabId
      && action.timestamp - last.timestamp < CAUSE_MS && out.length > 1) {
      out[out.length - 1] = { ...last, url: action.url }; // redirect: only the final page matters
      return;
    }
    out.push(action);
  });
  return out;
}

export const KINDS = {
  click: 'click', dblclick: 'dblclick', rightclick: 'rightclick', hover: 'hover', input: 'fill', check: 'check',
  select: 'select', upload: 'upload', press: 'press', drag: 'drag', scroll: 'scroll', expectText: 'expectText'
};

const envName = ({ field, name, type }) => {
  const base = (field || name || type || 'secret').replace(/([a-z\d])([A-Z])/g, '$1_$2').replace(/[^a-z\d]+/gi, '_').replace(/^_+|_+$/g, '');
  return `TEST_${(base || 'secret').toUpperCase()}`;
};

const DATA_FIELDS = ['value', 'checked', 'values', 'labels', 'files', 'key'];

export function describeStep(step) {
  const name = step.target?.name ? `"${step.target.name}"` : step.target ? `the ${step.target.tag}` : '';
  switch (step.kind) {
    case 'goto': return `Open ${step.url}`;
    case 'expectUrl': return `Page is ${new URL(step.url).pathname}`;
    case 'expectText': return `Text "${step.value}" is shown`;
    case 'click': return `Click ${name}`;
    case 'dblclick': return `Double-click ${name}`;
    case 'rightclick': return `Right-click ${name}`;
    case 'hover': return `Hover over ${name}`;
    case 'fill': return `Type into ${name}`;
    case 'check': return `${step.checked ? 'Check' : 'Uncheck'} ${name}`;
    case 'select': return `Choose ${step.labels?.length ? `"${step.labels.join('", "')}"` : step.values.join(', ')} in ${name}`;
    case 'upload': return `Upload ${step.files.join(', ')}`;
    case 'press': return `Press ${step.key}`;
    case 'drag': return `Drag ${name} to ${step.to.name ? `"${step.to.name}"` : `the ${step.to.tag}`}`;
    case 'scroll': return 'Scroll to load more';
    default: return step.kind;
  }
}

/** Attach each data-changing request to the step that caused it. */
function attachResponses(steps, requests) {
  requests.forEach(({ method, url, statusCode, timestamp, tabId }) => {
    const cause = steps.filter(step => step.tabId === tabId && step.timestamp <= timestamp + 50 && CAN_NAVIGATE.has(step.kind)).pop();
    if (!cause || cause.response || timestamp - cause.timestamp > RESPONSE_MS) return;
    cause.response = { method, status: statusCode, pattern: `${pathPattern(url)}(?:[?#]|$)` };
  });
}

/**
 * @returns {{steps: object[], secrets: string[], files: string[]}} steps carry
 *   `page` (0 for the first tab), and optionally `dialogs`, `response` and `opensPage`.
 */
export function buildSteps(recorded, { networkRequests = [] } = {}) {
  const actions = clean(upgradeActions((recorded || []).filter(Boolean)));
  const steps = [];
  const pages = [];
  const secrets = new Set();
  const files = new Set();

  actions.forEach(action => {
    const last = steps[steps.length - 1];
    if (action.type === 'dialog') {
      if (last) (last.dialogs ??= []).push(action.dialog);
      return;
    }

    const { tabId = 0, timestamp, url, id } = action;
    let page = pages.indexOf(tabId);
    if (page === -1) {
      page = pages.push(tabId) - 1;
      const opener = steps.filter(step => CAN_NAVIGATE.has(step.kind)).pop();
      const wasOpened = page > 0 && opener && opener.opensPage === undefined && (timestamp - opener.timestamp < CAUSE_MS || opener.target?.opensTab);
      if (wasOpened) opener.opensPage = page;
      // A tab nobody clicked open, or the first page: go there directly.
      if (!wasOpened && url) steps.push({ kind: 'goto', url, page, tabId, timestamp, isNewTab: page > 0, id });
      else if (url) steps.push({ kind: 'expectUrl', url, pattern: urlPattern(url), page, tabId, timestamp, id });
      if (action.type === 'navigation') return;
    }

    if (action.type === 'navigation') {
      const cause = steps.filter(step => step.tabId === tabId && !PASSIVE.has(step.kind)).pop();
      const wasCaused = !action.viaHistory && cause && CAN_NAVIGATE.has(cause.kind) && timestamp - cause.timestamp < CAUSE_MS;
      steps.push(wasCaused
        ? { kind: 'expectUrl', url, pattern: urlPattern(url), page, tabId, timestamp, id }
        : { kind: 'goto', url, page, tabId, timestamp, id });
      return;
    }

    const kind = KINDS[action.type];
    if (!kind) return;
    const step = { kind, page, tabId, timestamp, id, url };
    DATA_FIELDS.forEach(key => { if (action[key] !== undefined) step[key] = action[key]; });
    if (action.target) step.target = { ...action.target, frame: action.frame || [] };
    if (action.to) step.to = { ...action.to, frame: action.frame || [] };
    if (action.sensitive) {
      step.secret = envName(action.target);
      delete step.value;
      secrets.add(step.secret);
    }
    (action.files || []).forEach(file => files.add(file));
    steps.push(step);
  });

  attachResponses(steps, networkRequests);
  steps.forEach(step => { step.title = describeStep(step).replace(/\s+/g, ' ').slice(0, 120); });
  return { steps, secrets: [...secrets], files: [...files] };
}
