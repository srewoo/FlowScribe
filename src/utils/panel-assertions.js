/**
 * panel-assertions.js — turns the assertions added in the panel into test code.
 * Pure: takes the saved assertions and a framework, returns lines of code that
 * run after the last recorded step. JSON.stringify is used for every string
 * literal because its output is valid in both JavaScript and Python.
 */

const lit = (value) => JSON.stringify(String(value));
const collapse = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Elements that have a role without a role attribute.
const IMPLICIT_ROLES = {
  button: 'button, input[type="button"], input[type="submit"], input[type="reset"]',
  link: 'a[href]',
  textbox: 'textarea, input:not([type]), input[type="text"], input[type="email"], input[type="tel"], input[type="url"]',
  checkbox: 'input[type="checkbox"]',
  radio: 'input[type="radio"]',
  heading: 'h1, h2, h3, h4, h5, h6',
  img: 'img',
  list: 'ul, ol',
  listitem: 'li',
  table: 'table',
  combobox: 'select',
  dialog: 'dialog',
  navigation: 'nav',
  main: 'main'
};

/** XPath has no escape character, so mixed quotes need concat(). */
function xpathLiteral(text) {
  if (!text.includes("'")) return `'${text}'`;
  if (!text.includes('"')) return `"${text}"`;
  return `concat('${text.split("'").join(`', "'", '`)}')`;
}

/** Innermost elements containing the text, so <body> itself never matches. */
function textXPath(text) {
  const has = `contains(normalize-space(.), ${xpathLiteral(collapse(text))})`;
  return `//body//*[not(self::script or self::style) and ${has} and not(.//*[${has}])]`;
}

/** Resolve any selector type to plain CSS or XPath. */
function toQuery({ selectorType, selector }) {
  switch (selectorType) {
    case 'xpath': return { kind: 'xpath', query: selector };
    case 'text': return { kind: 'xpath', query: textXPath(selector) };
    case 'testid': {
      const value = lit(selector);
      return { kind: 'css', query: `[data-testid=${value}], [data-test=${value}], [data-cy=${value}]` };
    }
    case 'role': {
      const implicit = Object.hasOwn(IMPLICIT_ROLES, selector) ? `, ${IMPLICIT_ROLES[selector]}` : '';
      return { kind: 'css', query: `[role=${lit(selector)}]${implicit}` };
    }
    default: return { kind: 'css', query: selector };
  }
}

/** Expected value; text is compared with whitespace collapsed, as users see it. */
function expectedValue({ type, value, comparison }) {
  return type === 'text' && comparison !== 'matches' ? collapse(value) : String(value ?? '');
}

const COMPARISON_WORDS = {
  contains: 'contains', startsWith: 'starts with', endsWith: 'ends with', matches: 'matches'
};

function describe(assertion) {
  const { type, selector, value, attributeName, comparison } = assertion;
  const comparisonText = `${COMPARISON_WORDS[comparison] || 'equals'} "${value ?? ''}"`;
  const check = {
    text: `text ${comparisonText}`,
    value: `value ${comparisonText}`,
    attribute: `attribute ${attributeName} ${comparisonText}`,
    count: `count is ${value}`
  }[type] || `is ${type}`;
  return collapse(`${selector} ${check}`);
}

// ----- Playwright -----

function playwrightExpected(assertion) {
  const expected = expectedValue(assertion);
  // Playwright does not trim the element's text when it is given a pattern.
  const space = assertion.type === 'text' ? '\\s*' : '';
  const pattern = {
    contains: escapeRegex(expected),
    startsWith: `^${space}${escapeRegex(expected)}`,
    endsWith: `${escapeRegex(expected)}${space}$`,
    matches: expected
  }[assertion.comparison];
  return pattern === undefined ? lit(expected) : `new RegExp(${lit(pattern)})`;
}

function playwrightLines(assertion) {
  const { kind, query } = toQuery(assertion);
  const all = `page.locator(${lit(kind === 'xpath' ? `xpath=${query}` : query)})`;
  if (assertion.type === 'count') return [`await expect(${all}).toHaveCount(${Number(assertion.value)});`];

  const check = {
    visible: () => 'toBeVisible()',
    hidden: () => 'toBeHidden()',
    enabled: () => 'toBeEnabled()',
    disabled: () => 'toBeDisabled()',
    text: () => (assertion.comparison === 'contains'
      ? `toContainText(${lit(expectedValue(assertion))})`
      : `toHaveText(${playwrightExpected(assertion)})`),
    value: () => `toHaveValue(${playwrightExpected(assertion)})`,
    attribute: () => `toHaveAttribute(${lit(assertion.attributeName)}, ${playwrightExpected(assertion)})`
  }[assertion.type]();
  return [`await expect(${all}.first()).${check};`];
}

// ----- Cypress and Puppeteer share one in-page check -----

function jsCompare(actual, assertion) {
  const expected = lit(expectedValue(assertion));
  switch (assertion.comparison) {
    case 'contains': return `${actual}.includes(${expected})`;
    case 'startsWith': return `${actual}.startsWith(${expected})`;
    case 'endsWith': return `${actual}.endsWith(${expected})`;
    case 'matches': return `new RegExp(${expected}).test(${actual})`;
    default: return `${actual} === ${expected}`;
  }
}

function jsCondition(assertion) {
  const isVisible = "el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0 && getComputedStyle(el).visibility === 'visible'";
  const attribute = `el.getAttribute(${lit(assertion.attributeName)})`;
  return {
    visible: () => `!!el && ${isVisible}`,
    hidden: () => `!el || !(${isVisible})`,
    enabled: () => "!!el && !el.matches(':disabled')",
    disabled: () => "!!el && el.matches(':disabled')",
    text: () => `!!el && ${jsCompare("(el.textContent || '').replace(/\\s+/g, ' ').trim()", assertion)}`,
    value: () => `!!el && ${jsCompare('String(el.value)', assertion)}`,
    attribute: () => `!!el && ${attribute} !== null && ${jsCompare(`String(${attribute})`, assertion)}`,
    count: () => `els.length === ${Number(assertion.value)}`
  }[assertion.type]();
}

/** `type` is the TypeScript type of the found elements, or '' for JavaScript. */
function jsLookup(assertion, type = '') {
  const { kind, query } = toQuery(assertion);
  const lines = kind === 'css'
    ? [`const els = Array.from(doc.querySelectorAll${type && `<${type}>`}(${lit(query)}));`]
    : [
        `const found = doc.evaluate(${lit(query)}, doc, null, 7, null);`,
        `const els = Array.from({ length: found.snapshotLength }, (_, i) => found.snapshotItem(i))${type && ` as ${type}[]`};`
      ];
  return assertion.type === 'count' ? lines : [...lines, 'const el = els[0];'];
}

function cypressLines(assertion, type) {
  return [
    'cy.document().should((doc) => {',
    ...jsLookup(assertion, type).map(line => `  ${line}`),
    `  expect(${jsCondition(assertion)}, ${lit(describe(assertion))}).to.equal(true);`,
    '});'
  ];
}

function puppeteerLines(assertion) {
  return [
    'await page.waitForFunction(() => {',
    '  const doc = document;',
    ...jsLookup(assertion).map(line => `  ${line}`),
    `  return ${jsCondition(assertion)};`,
    `}, { timeout: 10000 }).catch((error) => assert.fail(${lit(`Expected: ${describe(assertion)}. `)} + error.message));`
  ];
}

// ----- Selenium (Python) -----

function pythonCompare(actual, assertion) {
  const expected = lit(expectedValue(assertion));
  switch (assertion.comparison) {
    case 'contains': return `${expected} in ${actual}`;
    case 'startsWith': return `${actual}.startswith(${expected})`;
    case 'endsWith': return `${actual}.endswith(${expected})`;
    case 'matches': return `re.search(${expected}, ${actual}) is not None`;
    default: return `${actual} == ${expected}`;
  }
}

function seleniumLines(assertion) {
  const { kind, query } = toQuery(assertion);
  const by = `By.${kind === 'xpath' ? 'XPATH' : 'CSS_SELECTOR'}, ${lit(query)}`;
  const one = `d.find_element(${by})`;
  const all = `d.find_elements(${by})`;
  // Selenium's own getters report "true" for boolean attributes, so read the raw one.
  const attribute = `d.execute_script("return arguments[0].getAttribute(arguments[1])", ${one}, ${lit(assertion.attributeName)})`;
  const condition = {
    visible: () => `${one}.is_displayed()`,
    hidden: () => `not any(e.is_displayed() for e in ${all}[:1])`,
    enabled: () => `${one}.is_enabled()`,
    disabled: () => `not ${one}.is_enabled()`,
    text: () => pythonCompare(`" ".join(${one}.get_attribute("textContent").split())`, assertion),
    value: () => pythonCompare(`(${one}.get_property("value") or "")`, assertion),
    attribute: () => `${attribute} is not None and ${pythonCompare(attribute, assertion)}`,
    count: () => `len(${all}) == ${Number(assertion.value)}`
  }[assertion.type]();
  return [`wait.until(lambda d: ${condition}, ${lit(`Expected: ${describe(assertion)}`)})`];
}

// ----- Selenium (Java) -----

function javaCompare(actual, assertion) {
  const expected = lit(expectedValue(assertion));
  switch (assertion.comparison) {
    case 'contains': return `${actual}.contains(${expected})`;
    case 'startsWith': return `${actual}.startsWith(${expected})`;
    case 'endsWith': return `${actual}.endsWith(${expected})`;
    case 'matches': return `java.util.regex.Pattern.compile(${expected}).matcher(${actual}).find()`;
    default: return `${actual}.equals(${expected})`;
  }
}

function seleniumJavaLines(assertion) {
  const { kind, query } = toQuery(assertion);
  const by = `By.${kind === 'xpath' ? 'xpath' : 'cssSelector'}(${lit(query)})`;
  const one = `d.findElement(${by})`;
  const all = `d.findElements(${by})`;
  const attribute = `${one}.getDomAttribute(${lit(assertion.attributeName)})`;
  const condition = {
    visible: () => `${one}.isDisplayed()`,
    hidden: () => `${all}.stream().limit(1).noneMatch(WebElement::isDisplayed)`,
    enabled: () => `${one}.isEnabled()`,
    disabled: () => `!${one}.isEnabled()`,
    text: () => javaCompare(`${one}.getDomProperty("textContent").replaceAll("\\\\s+", " ").trim()`, assertion),
    value: () => javaCompare(`String.valueOf(${one}.getDomProperty("value"))`, assertion),
    attribute: () => `${attribute} != null && ${javaCompare(attribute, assertion)}`,
    count: () => `${all}.size() == ${Number(assertion.value)}`
  }[assertion.type]();
  return [`wait.withMessage(${lit(`Expected: ${describe(assertion)}`)}).until(d -> ${condition});`];
}

const RENDERERS = {
  playwright: { lines: playwrightLines, indent: '    ', comment: '//' },
  cypress: { lines: a => cypressLines(a), indent: '    ', comment: '//' },
  'cypress-typescript': { lines: a => cypressLines(a, 'HTMLInputElement'), indent: '    ', comment: '//' },
  puppeteer: { lines: puppeteerLines, indent: '    ', comment: '//' },
  selenium: { lines: seleniumLines, indent: '        ', comment: '#' },
  'selenium-java': { lines: seleniumJavaLines, indent: '        ', comment: '//' }
};

const TYPES = new Set(['visible', 'hidden', 'enabled', 'disabled', 'text', 'value', 'attribute', 'count']);

/** Code lines for every panel assertion, indented for the test body. */
function renderAssertions(assertions, framework) {
  const renderer = RENDERERS[framework];
  if (!renderer || !Array.isArray(assertions)) return [];
  const { lines, indent, comment } = renderer;
  return assertions
    .filter(a => a && a.selector && TYPES.has(a.type))
    .flatMap(a => [`${comment} Check: ${describe(a)}`, ...lines(a)])
    .map(line => indent + line);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { renderAssertions };
}
