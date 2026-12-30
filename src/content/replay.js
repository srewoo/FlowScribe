/**
 * replay.js: performs one step on this page with page-level events. Files cannot
 * be chosen this way, so uploads are skipped.
 */
import { collapse, isVisible } from './element-info.js';
import { allRoots, findAll } from './locators.js';

const TIMEOUT_MS = 8000;
const HOVER_MENU_MS = 1000;
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

function rootFor(shadow = []) {
  let root = document;
  for (const host of shadow) root = root.querySelector(host)?.shadowRoot || document.createDocumentFragment();
  return root;
}

/** The step's preferred locator only: replay must prove what the script will use. */
export function locate({ locators, shadow }) {
  const [locator] = locators;
  return findAll(locator, locator.by === 'css' ? [rootFor(shadow)] : allRoots(document));
}

async function waitFor(check, describeFailure) {
  const end = Date.now() + TIMEOUT_MS;
  for (;;) {
    const result = check();
    if (result) return result;
    if (Date.now() > end) throw new Error(describeFailure());
    await sleep(100);
  }
}

// Page-level events cannot trigger CSS :hover, so a menu opened by the step before may stay hidden.
let afterHover = false;
let note = '';

async function findOne(target) {
  let found = [];
  const startedAt = Date.now();
  const element = await waitFor(() => {
    found = locate(target);
    if (found.length !== 1 || found[0].disabled) return null;
    if (isVisible(found[0])) return found[0];
    if (!afterHover || Date.now() - startedAt < HOVER_MENU_MS) return null;
    note = 'Used while hidden: replay cannot open menus that depend on a real mouse hover. The script can.';
    return found[0];
  }, () => (found.length === 0 ? 'Element not found'
    : found.length > 1 ? `Locator matches ${found.length} elements`
      : 'Element is hidden or disabled'));
  element.scrollIntoView({ block: 'center', inline: 'nearest' });
  return element;
}

function mouse(element, type, init = {}) {
  const { left, top, width, height } = element.getBoundingClientRect();
  const Event = type.startsWith('pointer') ? PointerEvent : MouseEvent;
  element.dispatchEvent(new Event(type, {
    bubbles: true, cancelable: true, composed: true, view: window, clientX: left + width / 2, clientY: top + height / 2, ...init
  }));
}

function press(element, init = {}) {
  ['pointerdown', 'mousedown'].forEach(type => mouse(element, type, init));
  element.focus?.();
  ['pointerup', 'mouseup'].forEach(type => mouse(element, type, init));
}

function click(element) {
  press(element);
  element.click();
}

const emit = (element, ...types) => types.forEach(type => element.dispatchEvent(new Event(type, { bubbles: true, composed: true })));

/** Goes through the native setter so frameworks such as React notice the change. */
function setValue(element, value) {
  element.focus();
  if (element.isContentEditable) {
    element.textContent = value;
  } else {
    const prototype = element.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, value);
  }
  emit(element, 'input', 'change');
}

function pressKey(element, combo) {
  const key = combo.replace('Shift+', '');
  const init = { key, code: key, shiftKey: combo !== key, bubbles: true, cancelable: true, composed: true };
  element.focus?.();
  const proceed = element.dispatchEvent(new KeyboardEvent('keydown', init));
  element.dispatchEvent(new KeyboardEvent('keyup', init));
  if (!proceed || key !== 'Enter') return;
  if (element.matches('button, a[href], summary')) element.click();
  else if (element.form && element.tagName === 'INPUT') {
    const submit = element.form.querySelector('button:not([type]), [type="submit"]');
    if (submit) submit.click(); else element.form.requestSubmit();
  }
}

const HANDLERS = {
  click: async ({ target }) => click(await findOne(target)),
  dblclick: async ({ target }) => { const el = await findOne(target); click(el); click(el); mouse(el, 'dblclick', { detail: 2 }); },
  rightclick: async ({ target }) => mouse(await findOne(target), 'contextmenu', { button: 2 }),
  hover: async ({ target }) => { const el = await findOne(target); ['pointerover', 'mouseover', 'mouseenter', 'mousemove'].forEach(t => mouse(el, t)); },
  fill: async ({ target, value }) => setValue(await findOne(target), value),
  check: async ({ target, checked }) => { const el = await findOne(target); if (el.checked !== checked) click(el); },
  select: async ({ target, values, labels }) => {
    const element = await findOne(target);
    const chosen = Array.from(element.options).filter(o => values.includes(o.value) || (!values.some(Boolean) && labels.includes(collapse(o.textContent))));
    if (chosen.length !== values.length) throw new Error('Option not found');
    Array.from(element.options).forEach(option => { option.selected = chosen.includes(option); });
    emit(element, 'input', 'change');
  },
  press: async ({ target, key }) => pressKey(target ? await findOne(target) : document.activeElement || document.body, key),
  drag: async ({ target, to }) => {
    const [from, zone] = [await findOne(target), await findOne(to)];
    const dataTransfer = new DataTransfer();
    const fire = (element, type) => element.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, composed: true, dataTransfer }));
    fire(from, 'dragstart');
    ['dragenter', 'dragover', 'drop'].forEach(type => fire(zone, type));
    fire(from, 'dragend');
  },
  scroll: async () => window.scrollTo(0, document.documentElement.scrollHeight),
  expectText: async ({ value }) => waitFor(
    () => findAll({ by: 'text', tag: '*', value }, allRoots(document)).some(isVisible) || (document.body.innerText || '').includes(value),
    () => `Text not shown: ${value}`
  )
};

export async function performStep(step) {
  const handler = HANDLERS[step.kind];
  if (!handler) return { status: 'skipped', reason: 'Files cannot be chosen during replay.' };
  note = '';
  await handler(step);
  afterHover = step.kind === 'hover';
  return { status: 'passed', reason: note };
}
