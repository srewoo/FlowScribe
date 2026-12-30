/**
 * locators.js: ways to find an element again, best first. Every candidate is
 * tried on the page while recording and kept only when it matches exactly one
 * element, so a generated script never has to guess.
 *
 * Shapes: {by:'testid',attr,value} {by:'role',role,name} {by:'label',value}
 * {by:'placeholder',value} {by:'text',tag,value} {by:'within',tag,text,inner} {by:'css',value}
 */
import { accessibleName, collapse, getRole, labelsOf } from './element-info.js';

export const TEST_ATTRIBUTES = ['data-testid', 'data-test-id', 'data-test', 'data-cy', 'data-qa', 'data-automation'];
const MAX_TEXT = 80;
const CONTAINERS = 'li, tr, article, section, fieldset, [role="row"], [role="listitem"], div';

const quote = (value) => `"${String(value).replace(/["\\]/g, '\\$&').replace(/\n/g, '\\a ')}"`;
export const attributeCss = (name, value) => `[${name}=${quote(value)}]`;

/** The document plus every open shadow root in it. */
export function allRoots(root) {
  const roots = [root];
  root.querySelectorAll('*').forEach(el => { if (el.shadowRoot) roots.push(...allRoots(el.shadowRoot)); });
  return roots;
}

function isGenerated(value) {
  return /^\d|[0-9a-f]{8,}|\d{4,}|^:|[-_:]r?\d+[-_:]?$|^(radix|headlessui|mui|ember|uuid|temp|generated|react-select)\b/i.test(value)
    || (/\d/.test(value) && /[a-z]/i.test(value) && !/[-_]/.test(value) && value.length > 12);
}

const isStableClass = (name) => !/[^\w-]|\d{3,}|^(css|sc|jss|emotion|ng|svelte)-|__[\w-]{5,}$|^(is|has)-/.test(name)
  && !/^(active|open|selected|focus|focused|hover|disabled|show|visible|checked|current)$/.test(name)
  && !/(--|__|-|_)(active|open|opened|selected|focus|focused|hover|hovered|disabled|expanded|pressed|checked|current)$/i.test(name)
  && !(/\d/.test(name) && /[A-Z]/.test(name)) && name.length < 40;

// ----- CSS -----

function cssPart(element, withPosition) {
  if (element.id && !isGenerated(element.id)) return `#${CSS.escape(element.id)}`;
  const tag = element.tagName.toLowerCase();
  const classes = Array.from(element.classList).filter(isStableClass).slice(0, 2).map(name => `.${CSS.escape(name)}`).join('');
  if (!withPosition) return CSS.escape(tag) + classes;
  const twins = Array.from(element.parentNode.children).filter(el => el.tagName === element.tagName);
  return CSS.escape(tag) + (twins.length > 1 ? `:nth-of-type(${twins.indexOf(element) + 1})` : '');
}

/** Shortest CSS that matches only this element inside its document or shadow root. */
export function uniqueCss(element) {
  const root = element.getRootNode();
  const matchesOnlyThis = (css) => {
    const found = root.querySelectorAll(css);
    return found.length === 1 && found[0] === element;
  };
  const tag = CSS.escape(element.tagName.toLowerCase());
  const attributes = [...TEST_ATTRIBUTES, 'name', 'aria-label', 'title', 'placeholder']
    .filter(name => element.getAttribute(name)).map(name => tag + attributeCss(name, element.getAttribute(name)));
  const simple = [cssPart(element, false), ...attributes].find(matchesOnlyThis);
  if (simple) return simple;

  for (const withPosition of [false, true]) {
    let path = cssPart(element, withPosition);
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      path = `${cssPart(parent, withPosition)} > ${path}`;
      if (matchesOnlyThis(path)) return path;
    }
  }
  return cssPart(element, true);
}

/** CSS of each shadow host between the document and the element. */
export function shadowPath(element) {
  const hosts = [];
  for (let root = element.getRootNode(); root.host; root = root.host.getRootNode()) hosts.unshift(uniqueCss(root.host));
  return hosts;
}

// ----- Matching (also used by replay) -----

const inAll = (roots, css) => roots.flatMap(root => Array.from(root.querySelectorAll(css)));

function byRole(roots, { role, name }) {
  const implicit = {
    button: 'button, input', link: 'a[href]', heading: 'h1, h2, h3, h4, h5, h6', img: 'img', option: 'option',
    combobox: 'select, input', listbox: 'select', textbox: 'input, textarea'
  }[role] || 'input';
  return inAll(roots, `[role=${quote(role)}], ${implicit}`).filter(el => getRole(el) === role && accessibleName(el) === name);
}

/** Smallest elements whose whole text is exactly this. */
function byText(roots, { tag, value }) {
  const isMatch = (el) => collapse(el.textContent) === value;
  return inAll(roots, tag || '*').filter(el => !['SCRIPT', 'STYLE'].includes(el.tagName) && isMatch(el) && !Array.from(el.children).some(isMatch));
}

const containsText = (el, text) => collapse(el.textContent).toLowerCase().includes(text.toLowerCase());

export function findAll(locator, roots) {
  switch (locator.by) {
    case 'testid': return inAll(roots, attributeCss(locator.attr, locator.value));
    case 'role': return byRole(roots, locator);
    case 'label': return inAll(roots, 'input, select, textarea, [aria-label]')
      .filter(el => labelsOf(el).includes(locator.value) || collapse(el.getAttribute('aria-label')) === locator.value);
    case 'placeholder': return inAll(roots, attributeCss('placeholder', locator.value));
    case 'text': return byText(roots, locator);
    case 'within': return inAll(roots, locator.tag).filter(el => containsText(el, locator.text))
      .flatMap(el => findAll(locator.inner, [el]));
    default: return inAll(roots, locator.value);
  }
}

/** A button repeated per row is found through the row: "Add to cart" in "Blue mug". */
function withinContainer(element, inner, roots) {
  for (let box = element.parentElement?.closest(CONTAINERS); box; box = box.parentElement?.closest(CONTAINERS)) {
    const tag = box.tagName.toLowerCase();
    if (tag === 'div' && !box.querySelector('h1, h2, h3, h4, h5, h6, strong, a')) continue;
    if (findAll(inner, [box]).length !== 1) return null;
    const texts = Array.from(box.querySelectorAll('h1, h2, h3, h4, h5, h6, strong, a, td, th, span, p, label'))
      .filter(el => el.children.length === 0 && !element.contains(el))
      .map(el => collapse(el.textContent))
      .filter(text => text.length > 2 && text.length < 60 && /[a-z\u00C0-\uFFFF]/i.test(text));
    for (const text of texts) {
      const boxes = inAll(roots, tag).filter(el => containsText(el, text));
      if (boxes.length === 1 && boxes[0] === box) return { by: 'within', tag, text, inner };
    }
  }
  return null;
}

/** Ranked locators that each match only this element. The last one is always CSS. */
export function buildLocators(element) {
  const roots = allRoots(element.ownerDocument);
  const tag = element.tagName.toLowerCase();
  const locators = [];
  const add = (locator) => {
    const found = findAll(locator, roots);
    if (found.length !== 1 || found[0] !== element) return false;
    locators.push(locator);
    return true;
  };

  TEST_ATTRIBUTES.forEach(attr => {
    const value = element.getAttribute(attr);
    if (value) add({ by: 'testid', attr, value });
  });

  const role = getRole(element);
  const name = accessibleName(element);
  const text = collapse(element.textContent);
  const usesText = text && text.length <= MAX_TEXT && !element.isContentEditable
    && !element.matches('input, select, textarea') && !element.querySelector('a, button, select, textarea');
  const isNamed = role && name && name.length <= MAX_TEXT;
  let repeated = false;
  if (isNamed) repeated = !add({ by: 'role', role, name });
  labelsOf(element).slice(0, 1).forEach(value => add({ by: 'label', value }));
  if (element.getAttribute('placeholder')) add({ by: 'placeholder', value: element.getAttribute('placeholder') });
  if (element.id && !isGenerated(element.id)) add({ by: 'css', value: `#${CSS.escape(element.id)}` });
  if (element.getAttribute('name')) {
    const value = element.type === 'radio' || element.type === 'checkbox' ? attributeCss('value', element.value) : '';
    add({ by: 'css', value: tag + attributeCss('name', element.getAttribute('name')) + value }) ||
      add({ by: 'css', value: tag + attributeCss('name', element.getAttribute('name')) });
  }
  ['aria-label', 'title', 'alt'].forEach(attr => {
    if (element.getAttribute(attr)) add({ by: 'css', value: tag + attributeCss(attr, element.getAttribute(attr)) });
  });
  if (usesText) repeated = !add({ by: 'text', tag, value: text }) || repeated;
  if (repeated && !element.getRootNode().host) {
    // Text is understood by every framework, so it is tried before the role.
    const row = (usesText && withinContainer(element, { by: 'text', tag, value: text }, roots))
      || (isNamed && element.getAttribute('aria-label') && withinContainer(element, { by: 'css', value: tag + attributeCss('aria-label', name) }, roots));
    if (row) add(row);
  }
  const css = uniqueCss(element);
  if (!locators.some(locator => locator.by === 'css' && locator.value === css)) locators.push({ by: 'css', value: css });
  return locators;
}
