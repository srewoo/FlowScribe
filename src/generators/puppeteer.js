/**
 * puppeteer.js: Puppeteer with Node's built-in test runner.
 */
import { renderAssertions } from '../utils/panel-assertions.js';
import { attributeCss, camel, js, jsRegex, Lines, PageObjects, testFile, toXPath, translate } from './emit-utils.js';

const pageVar = (page) => (page === 0 ? 'page' : `page${page + 1}`);
const xpath = (locator) => { const path = toXPath(locator); return path && `::-p-xpath(${path})`; };
const DIALECT = {
  testid: ({ attr, value }, target) => (target.shadow.length ? null : attributeCss(attr, value)),
  placeholder: ({ value }, target) => (target.shadow.length ? null : attributeCss('placeholder', value)),
  text: (locator, target) => (target.shadow.length ? null : xpath(locator)),
  within: xpath,
  css: ({ value }, { shadow }) => [...shadow, value].join(' >>> ')
};

const HELPERS = {
  secret: [
    'function secret(name) {', '  const value = process.env[name];',
    '  if (!value) throw new Error(`Set the ${name} environment variable`);', '  return value;', '}'
  ],
  expectUrl: [
    'async function expectUrl(page, pattern) {',
    '  const matches = (source) => new RegExp(source).test(window.location.href);',
    '  await page.waitForFunction(matches, {}, pattern.source)',
    '    .catch(() => assert.fail(`Expected the address to match ${pattern}, but it is ${page.url()}`));', '}'
  ],
  frame: [
    'async function frame(parent, selector) {', '  const element = await parent.waitForSelector(selector);',
    '  return element.contentFrame();', '}'
  ],
  setChecked: [
    'async function setChecked(parent, selector, checked) {', '  const element = await parent.waitForSelector(selector, { visible: true });',
    '  if (await element.evaluate(input => input.checked) !== checked) await element.click();', '}'
  ],
  dragTo: [
    'async function dragTo(page, source, target) {',
    '  const from = await page.waitForSelector(source, { visible: true });',
    '  await from.hover();', '  await from.hover(); // the first move can close a menu and shift the page', '  await page.mouse.down();',
    '  await (await page.waitForSelector(target, { visible: true })).hover();', '  await page.mouse.up();', '}'
  ]
};

export function emitPuppeteer({ steps, secrets }, { pageObjects = false, screenshots = false, assertions = [], title }) {
  const body = new Lines('  ');
  const used = new Set(secrets.length ? ['secret'] : []);
  const objects = new PageObjects(pageObjects, (className, field) => `${camel(className)}.${field}`);
  const find = (step, target) => objects.use(step, target, js(translate(target, DIALECT)));
  const helper = (name) => { used.add(name); return name; };
  let responses = 0;

  const actions = {
    click: (step, at, sel) => `await ${at}.locator(${sel}).click();`,
    dblclick: (step, at, sel) => `await ${at}.locator(${sel}).click({ count: 2 });`,
    rightclick: (step, at, sel) => `await ${at}.locator(${sel}).click({ button: 'right' });`,
    hover: (step, at, sel) => `await ${at}.locator(${sel}).hover();`,
    fill: ({ secret, value }, at, sel) => `await ${at}.locator(${sel}).fill(${secret ? `secret(${js(secret)})` : js(value)});`,
    check: ({ checked }, at, sel) => `await ${helper('setChecked')}(${at}, ${sel}, ${checked});`,
    select: ({ values }, at, sel) => `await (await ${at}.waitForSelector(${sel})).select(${values.map(js).join(', ')});`,
    upload: ({ files }, at, sel) => `await (await ${at}.waitForSelector(${sel})).uploadFile(${files.map(file => js(testFile(file))).join(', ')});`,
    press: ({ key }, at, sel, page) => (key.startsWith('Shift+')
      ? [`await ${page}.keyboard.down('Shift');`, `await (await ${at}.waitForSelector(${sel})).press(${js(key.slice(6))});`, `await ${page}.keyboard.up('Shift');`]
      : `await (await ${at}.waitForSelector(${sel})).press(${js(key)});`),
    drag: (step, at, sel) => `await ${helper('dragTo')}(${at}, ${sel}, ${find(step, step.to)});`
  };
  const answerDialogs = (page, [first, ...rest]) => {
    const answer = first.accepted ? `accept(${first.kind === 'prompt' ? js(first.text) : ''})` : 'dismiss()';
    if (rest.length === 0) return [`${page}.once('dialog', dialog => dialog.${answer});`];
    return [`${page}.once('dialog', dialog => {`, ...answerDialogs(page, rest).map(line => `  ${line}`), `  return dialog.${answer};`, '});'];
  };

  const pressAnywhere = (page, key) => (key.startsWith('Shift+')
    ? [`await ${page}.keyboard.down('Shift');`, `await ${page}.keyboard.press(${js(key.slice(6))});`, `await ${page}.keyboard.up('Shift');`]
    : `await ${page}.keyboard.press(${js(key)});`);

  let current = 0;
  steps.forEach((step, index) => {
    const page = pageVar(step.page);
    if (index > 0) body.add('');
    body.add(`// ${step.title}`);
    if (step.page < current) body.add(`await ${page}.bringToFront();`); // Chrome pauses background tabs
    current = step.page;
    if (step.kind === 'goto') {
      if (step.isNewTab) body.add(`const ${page} = await browser.newPage();`);
      body.add(`await ${page}.goto(${js(step.url)});`);
    } else if (step.kind === 'expectUrl') body.add(`await ${helper('expectUrl')}(${page}, ${jsRegex(step.pattern)});`);
    else if (step.kind === 'expectText') body.add(`await ${page}.waitForSelector(${js(`::-p-text(${step.value})`)}, { visible: true });`);
    else if (step.kind === 'scroll') body.add(`await ${page}.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));`);
    else if (!step.target) body.add(pressAnywhere(page, step.key));
    else {
      const at = step.target.frame.reduce((parent, css) => `await ${helper('frame')}(${parent}, ${js(css)})`, page);
      const selector = find(step, step.target);
      if (step.dialogs) body.add(answerDialogs(page, step.dialogs));
      if (step.response) body.add(`const response${++responses} = ${page}.waitForResponse(response => response.request().method() === ${js(step.response.method)} && ${jsRegex(step.response.pattern)}.test(response.url()));`);
      if (step.opensPage) body.add(`const ${pageVar(step.opensPage)}Promise = new Promise(resolve => ${page}.once('popup', resolve));`);
      body.add(actions[step.kind](step, step.target.frame.length ? `(${at})` : at, selector, page));
      if (step.response) body.add(`assert.strictEqual((await response${responses}).status(), ${step.response.status});`);
      if (step.opensPage) body.add(`const ${pageVar(step.opensPage)} = await ${pageVar(step.opensPage)}Promise;`);
    }
    if (screenshots && ['goto', 'expectUrl'].includes(step.kind)) body.add(`await ${page}.screenshot({ path: 'step-${index + 1}.png', fullPage: true });`);
  });

  const lastPage = pageVar(steps[steps.length - 1]?.page || 0);
  const checks = renderAssertions(assertions, 'puppeteer').map(line => line.slice(2).replace(/^(\s*await )page\./, `$1${lastPage}.`));
  const pages = objects.list();
  return {
    path: 'tests/recorded.test.js',
    body: [...body.list, ...checks],
    code: [
      "const { test, before, after } = require('node:test');", "const assert = require('node:assert');", "const puppeteer = require('puppeteer');",
      ...pages.map(({ className }) => `const ${camel(className)} = require('../pages/${className}');`), '',
      ...(secrets.length ? [`// Set before running: ${secrets.join(', ')}`] : []),
      ...Object.keys(HELPERS).filter(name => used.has(name)).flatMap(name => [...HELPERS[name], '']),
      'let browser;', 'before(async () => { browser = await puppeteer.launch({ defaultViewport: { width: 1280, height: 720 } }); });',
      'after(() => browser?.close());', '',
      `test(${js(title)}, async () => {`, '  const page = await browser.newPage();', '  page.setDefaultTimeout(15000);', '',
      ...body.list, ...(checks.length ? ['', ...checks] : []), '});', ''
    ].join('\n'),
    pages: pages.map(({ className, fields }) => ({
      path: `pages/${className}.js`,
      code: ['module.exports = {', ...fields.map(([name, selector]) => `  ${name}: ${selector},`), '};', ''].join('\n')
    }))
  };
}
