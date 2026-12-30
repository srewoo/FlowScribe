/**
 * playwright.js: Playwright Test, in TypeScript or JavaScript.
 */
import { renderAssertions } from '../utils/panel-assertions.js';
import { camel, js, jsRegex, Lines, PageObjects, testFile, translate } from './emit-utils.js';

const pageVar = (page) => (page === 0 ? 'page' : `page${page + 1}`);

const DIALECT = {
  testid: ({ attr, value }) => (attr === 'data-testid' ? `getByTestId(${js(value)})` : `locator(${js(`[${attr}=${JSON.stringify(value)}]`)})`),
  role: ({ role, name }) => `getByRole(${js(role)}, { name: ${js(name)}, exact: true })`,
  label: ({ value }) => `getByLabel(${js(value)}, { exact: true })`,
  placeholder: ({ value }) => `getByPlaceholder(${js(value)}, { exact: true })`,
  text: ({ value }) => `getByText(${js(value)}, { exact: true })`,
  within: ({ tag, text, inner }) => `locator(${js(tag)}).filter({ hasText: ${js(text)} }).${DIALECT[inner.by](inner)}`,
  css: ({ value }, target) => [...(target?.shadow || []), value].map(css => `locator(${js(css)})`).join('.')
};

function locatorCode(target) {
  const frames = target.frame.map(css => `.frameLocator(${js(css)})`).join('');
  return `page${frames}.${translate(target, DIALECT)}`;
}

/** Later dialogs are answered from inside the first handler, so each answer is used once. */
function dialogHandler(page, [first, ...rest]) {
  const answer = first.accepted ? `accept(${first.kind === 'prompt' ? js(first.text) : ''})` : 'dismiss()';
  if (rest.length === 0) return [`${page}.once('dialog', dialog => dialog.${answer});`];
  return [`${page}.once('dialog', dialog => {`, ...dialogHandler(page, rest).map(line => `  ${line}`), `  return dialog.${answer};`, '});'];
}

export function emitPlaywright({ steps, secrets }, { language = 'typescript', pageObjects = false, screenshots = false, assertions = [], title }) {
  const isTs = language === 'typescript';
  const objects = new PageObjects(pageObjects, (className, field, page) => {
    const name = `${camel(className)}${page || ''}`;
    (declared[page] ??= new Set()).add(`const ${name} = new ${className}(${pageVar(page)});`);
    return `${name}.${field}`;
  });
  const declared = []; // per page: its page objects, written as soon as the page exists
  const pageStarts = [0]; // per page: where in the body it starts to exist
  const body = new Lines('  ');
  let responses = 0;

  const find = (step, target) => {
    const code = locatorCode(target);
    return pageObjects ? objects.use(step, target, code) : code.replace(/^page/, pageVar(step.page));
  };
  const actions = {
    click: () => 'click()', dblclick: () => 'dblclick()', rightclick: () => "click({ button: 'right' })", hover: () => 'hover()',
    fill: ({ secret, value }) => `fill(${secret ? `secret(${js(secret)})` : js(value)})`,
    check: ({ checked }) => (checked ? 'check()' : 'uncheck()'),
    select: ({ values, labels }) => {
      const options = values.every(Boolean) ? values.map(js) : labels.map(label => `{ label: ${js(label)} }`);
      return `selectOption(${options.length === 1 ? options[0] : `[${options.join(', ')}]`})`;
    },
    upload: ({ files }) => `setInputFiles([${files.map(file => js(testFile(file))).join(', ')}])`,
    press: ({ key }) => `press(${js(key)})`
  };

  steps.forEach((step, index) => {
    const page = pageVar(step.page);
    if (index > 0) body.add('');
    body.add(`// ${step.title}`);
    if (step.kind === 'goto') {
      if (step.isNewTab) {
        body.add(`const ${page} = await page.context().newPage();`);
        pageStarts[step.page] = body.list.length;
      }
      body.add(`await ${page}.goto(${js(step.url)});`);
    } else if (step.kind === 'expectUrl') {
      body.add(`await expect(${page}).toHaveURL(${jsRegex(step.pattern)});`);
    } else if (step.kind === 'expectText') {
      body.add(`await expect(${page}.getByText(${js(step.value)}).first()).toBeVisible();`);
    } else if (step.kind === 'scroll') {
      body.add(`await ${page}.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));`);
    } else if (!step.target) {
      body.add(`await ${page}.keyboard.press(${js(step.key)});`);
    } else {
      const target = find(step, step.target);
      const destination = step.to && find(step, step.to);
      if (step.dialogs) body.add(dialogHandler(page, step.dialogs));
      if (step.response) {
        const { method, pattern } = step.response;
        body.add(`const response${++responses} = ${page}.waitForResponse(response => response.request().method() === ${js(method)} && ${jsRegex(pattern)}.test(response.url()));`);
      }
      if (step.opensPage) body.add(`const ${pageVar(step.opensPage)}Promise = ${page}.waitForEvent('popup');`);
      if (step.kind === 'drag') body.add(`await ${target}.hover(); // closes menus that would shift the page mid-drag`);
      body.add(`await ${target}.${step.kind === 'drag' ? `dragTo(${destination})` : actions[step.kind](step)};`);
      if (step.response) body.add(`expect((await response${responses}).status()).toBe(${step.response.status});`);
      if (step.opensPage) {
        body.add(`const ${pageVar(step.opensPage)} = await ${pageVar(step.opensPage)}Promise;`);
        pageStarts[step.opensPage] = body.list.length;
      }
    }
    if (screenshots && ['goto', 'expectUrl'].includes(step.kind)) {
      body.add(`await ${page}.screenshot({ path: 'screenshots/step-${index + 1}.png', fullPage: true });`);
    }
  });

  // Last one first, so the earlier positions stay right.
  pageStarts.map((start, page) => [start, page]).sort(([a], [b]) => b - a).forEach(([start, page]) => {
    const lines = [...(declared[page] || [])].map(line => `  ${line}`);
    body.list.splice(start, 0, ...lines, ...(page === 0 && lines.length ? [''] : []));
  });

  const lastPage = pageVar(steps[steps.length - 1]?.page || 0);
  const checks = renderAssertions(assertions, 'playwright')
    .map(line => line.slice(2).replace(/^(\s*await expect\()page\./, `$1${lastPage}.`));
  const pages = objects.list();
  const ext = isTs ? 'ts' : 'js';
  const code = [
    "import { test, expect } from '@playwright/test';",
    ...pages.map(({ className }) => `import { ${className} } from '../pages/${className}${isTs ? '' : '.js'}';`),
    '',
    ...(secrets.length ? [
      `// Set before running: ${secrets.join(', ')}`,
      `function secret(name${isTs ? ': string' : ''}) {`,
      '  const value = process.env[name];',
      '  if (!value) throw new Error(`Set the ${name} environment variable`);',
      '  return value;', '}', ''
    ] : []),
    `test(${js(title)}, async ({ page }) => {`,
    ...body.list,
    ...(checks.length ? ['', ...checks] : []),
    '});', ''
  ].join('\n');

  return {
    path: `tests/recorded.spec.${ext}`,
    body: [...body.list, ...checks],
    code,
    pages: pages.map(({ className, fields }) => ({
      path: `pages/${className}.${ext}`,
      code: [
        ...(isTs ? ["import type { Locator, Page } from '@playwright/test';", ''] : []),
        `export class ${className} {`,
        ...(isTs ? [...fields.map(([name]) => `  readonly ${name}: Locator;`), ''] : []),
        `  constructor(page${isTs ? ': Page' : ''}) {`,
        ...fields.map(([name, locator]) => `    this.${name} = ${locator};`),
        '  }', '}', ''
      ].join('\n')
    }))
  };
}
