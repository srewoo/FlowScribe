/**
 * emit-utils.js: string literals, names and page objects shared by the emitters.
 */

/** Single-quoted JavaScript literal. */
export const js = (value) => `'${JSON.stringify(String(value)).slice(1, -1).replace(/\\"/g, '"').replace(/'/g, "\\'")
  .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')}'`;

/** Double-quoted literal, valid in Python and Java. */
export const dq = (value) => JSON.stringify(String(value));

export const jsRegex = (pattern) => `/${pattern.replace(/\//g, '\\/')}/`;
export const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

const words = (text) => String(text).replace(/([a-z\d])([A-Z])/g, '$1 $2').split(/[^a-zA-Z\d]+/).filter(Boolean).slice(0, 5);
const capital = (word) => word[0].toUpperCase() + word.slice(1).toLowerCase();
export const pascal = (text) => words(text).map(capital).join('');
export const camel = (text) => { const name = pascal(text); return name && name[0].toLowerCase() + name.slice(1); };

const SUFFIXES = { checkbox: 'Checkbox', radio: 'Radio', select: 'Select', file: 'File', text: 'Input', editable: 'Editor' };
const ROLE_SUFFIXES = { button: 'Button', link: 'Link', heading: 'Heading', tab: 'Tab', menuitem: 'MenuItem' };

function elementName(target) {
  const suffix = SUFFIXES[target.kind] || ROLE_SUFFIXES[target.role] || '';
  let name = camel(target.name) || camel(target.field) || camel(target.tag);
  if (/^\d/.test(name)) name = `item${name}`;
  return suffix && !name.toLowerCase().endsWith(suffix.toLowerCase()) ? name + suffix : name || 'element';
}

function pageName(url) {
  const part = new URL(url).pathname.split('/').filter(p => p && !/\d{3,}|^[0-9a-f-]{16,}$/i.test(p)).slice(-2).join(' ').replace(/\.\w+$/, '');
  const name = pascal(part) || 'Home';
  return `${/^\d/.test(name) ? `P${name}` : name}Page`;
}

/**
 * Collects the elements each page uses. When page objects are off, `use`
 * returns the locator itself, so emitters write one code path for both.
 */
export class PageObjects {
  /** @param {(pageClass: string, field: string, page: number) => string} reference */
  constructor(enabled, reference) {
    this.enabled = enabled;
    this.reference = reference;
    this.pages = new Map(); // class name -> Map(field -> locator)
  }

  use(step, target, locator) {
    if (!this.enabled) return locator;
    const className = pageName(step.url);
    if (!this.pages.has(className)) this.pages.set(className, new Map());
    const fields = this.pages.get(className);
    const base = elementName(target);
    let field = base;
    for (let n = 2; fields.has(field) && fields.get(field) !== locator; n++) field = `${base}${n}`;
    fields.set(field, locator);
    return this.reference(className, field, step.page);
  }

  list() {
    return [...this.pages].map(([className, fields]) => ({ className, fields: [...fields] }));
  }
}

/** Collects lines at a fixed indent; nested arrays are not needed because blocks indent themselves. */
export class Lines {
  constructor(indent) { this.indent = indent; this.list = []; }
  add(...lines) { lines.flat().forEach(line => this.list.push(line === '' ? '' : this.indent + line)); }
}

export const testFile = (file) => `test-files/${file}`;

/** First locator this framework can express. CSS is always present as the last one. */
export function translate(target, dialect) {
  for (const locator of target.locators) {
    const code = dialect[locator.by]?.(locator, target);
    if (code) return code;
  }
  throw new Error(`No usable locator for ${target.name || target.tag}`);
}

/** XPath string literal; XPath has no escapes, so mixed quotes need concat(). */
export function xpathText(text) {
  if (!text.includes("'")) return `'${text}'`;
  if (!text.includes('"')) return `"${text}"`;
  return `concat('${text.split("'").join(`', "'", '`)}')`;
}

const LOWER = "'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz'";

/** XPath for the text and row locators, for frameworks without their own. */
export function toXPath(locator) {
  if (locator.by === 'text') {
    const isText = `normalize-space(.)=${xpathText(locator.value)}`;
    return `//${locator.tag}[${isText} and not(.//*[${isText}])]`;
  }
  const row = `//${locator.tag}[contains(translate(normalize-space(.), ${LOWER}), ${xpathText(locator.text.toLowerCase())})]`;
  if (locator.inner.by === 'text') return row + toXPath(locator.inner);
  const [, tag, attribute, value] = locator.inner.value.match(/^([\w-]+)\[([\w-]+)="(.*)"\]$/) || [];
  return tag ? `${row}//${tag}[@${attribute}=${xpathText(value.replace(/\\(.)/g, '$1'))}]` : null;
}

export const attributeCss = (name, value) => `[${name}="${String(value).replace(/["\\]/g, '\\$&')}"]`;
