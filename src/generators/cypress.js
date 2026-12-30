/**
 * cypress.js: Cypress 15.10 or newer (secrets use cy.env), in TypeScript or JavaScript.
 */
import { renderAssertions } from '../utils/panel-assertions.js';
import { attributeCss, camel, escapeRegex, js, jsRegex, Lines, PageObjects, testFile, translate } from './emit-utils.js';

const wholeText = (text) => `/^\\s*${escapeRegex(text).replace(/\s+/g, '\\s+')}\\s*$/`;
const css = (value) => ({ verb: 'get', args: js(value) });

/** Only a CSS path can lead through shadow roots here. */
const outsideShadow = (build) => (locator, target) => (target?.shadow?.length ? null : build(locator));

const DIALECT = {
  testid: outsideShadow(({ attr, value }) => css(attributeCss(attr, value))),
  placeholder: outsideShadow(({ value }) => css(attributeCss('placeholder', value))),
  text: outsideShadow(({ tag, value }) => ({ verb: 'contains', args: `${js(tag)}, ${wholeText(value)}` })),
  within: outsideShadow(({ tag, text, inner }) => {
    const child = DIALECT[inner.by](inner);
    return { verb: 'contains', args: `${js(tag)}, ${js(text)}`, then: `.${child.verb === 'get' ? 'find' : 'contains'}(${child.args})` };
  }),
  css: ({ value }, target) => (target?.shadow?.length
    ? { verb: 'get', args: js(target.shadow[0]), then: [...target.shadow.slice(1), value].map(part => `.shadow().find(${js(part)})`).join('') }
    : css(value))
};

function locatorCode(target) {
  const { verb, args, then = '' } = translate(target, DIALECT);
  if (target.frame.length === 0) return `cy.${verb}(${args})${then}`;
  const frames = target.frame.map((frame, i) => `${i ? '.find' : 'cy.get'}(${js(frame)}).its('0.contentDocument.body').should('not.be.empty').then(cy.wrap)`);
  return `${frames.join('')}.${verb === 'get' ? 'find' : verb}(${args})${then}`;
}

const KEYS = { Enter: '{enter}', Escape: '{esc}', ArrowUp: '{upArrow}', ArrowDown: '{downArrow}', ArrowLeft: '{leftArrow}', ArrowRight: '{rightArrow}' };
const PICKED = new Set(['range', 'color']); // set by dragging or a picker, cannot be typed

const HELPERS = {
  setValue: (isTs) => [
    '// Sets sliders and colours the way a user would, so the page notices.',
    `const setValue = (value${isTs ? ': string' : ''}) => ($input${isTs ? ': JQuery<HTMLElement>' : ''}) => {`,
    `  const input = $input[0]${isTs ? ' as HTMLInputElement' : ''};`,
    `  const win = input.ownerDocument.defaultView${isTs ? ' as any' : ''};`,
    `  Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')${isTs ? '!.set!' : '.set'}.call(input, value);`,
    "  ['input', 'change'].forEach(type => input.dispatchEvent(new win.Event(type, { bubbles: true })));",
    '};', ''
  ]
};

export function emitCypress({ steps, secrets }, { language = 'javascript', pageObjects = false, screenshots = false, assertions = [], title }) {
  const isTs = language === 'typescript';
  const body = new Lines('  ');
  const helpers = new Set();
  const warnings = [];
  const objects = new PageObjects(pageObjects, (className, field) => `${camel(className)}.${field}`);
  const find = (step, target) => objects.use(step, target, locatorCode(target));
  let responses = 0;
  let hovered = false;

  const fill = (step, target) => {
    if (step.secret) {
      return [`${target}.clear();`, `cy.env([${js(step.secret)}]).then((env) => {`, `  ${target}.type(env.${step.secret}, { log: false, parseSpecialCharSequences: false });`, '});'];
    }
    if (PICKED.has(step.target.type)) { helpers.add('setValue'); return [`${target}.then(setValue(${js(step.value)}));`]; }
    return [`${target}.clear();`, ...(step.value ? [`${target}.type(${js(step.value)}, { parseSpecialCharSequences: false });`] : [])];
  };
  const press = ({ key, target: { kind } = {} }, target) => {
    const [name, shift] = [key.replace('Shift+', ''), key.startsWith('Shift+')];
    if (kind === 'text' || kind === 'editable') {
      return KEYS[name] ? [`${target}.type(${js((shift ? '{shift}' : '') + KEYS[name])});`] : ["cy.press(Cypress.Keyboard.Keys.TAB);"];
    }
    if (name === 'Enter' && target) return [`${target}.click();`];
    return KEYS[name] ? [`cy.get('body').type(${js(KEYS[name])});`] : ["cy.press(Cypress.Keyboard.Keys.TAB);"];
  };
  const force = () => (hovered ? '{ force: true }' : '');
  const actions = {
    click: (step, target) => [`${target}.click(${force()});`],
    dblclick: (step, target) => [`${target}.dblclick(${force()});`],
    rightclick: (step, target) => [`${target}.rightclick(${force()});`],
    hover: (step, target) => [`${target}.trigger('mouseover').trigger('mouseenter');`],
    fill, press,
    check: (step, target) => [`${target}.${step.checked ? 'check' : 'uncheck'}();`],
    select: ({ values, labels }, target) => {
      const options = (values.every(Boolean) ? values : labels).map(js);
      return [`${target}.select(${options.length === 1 ? options[0] : `[${options.join(', ')}]`});`];
    },
    upload: ({ files }, target) => [`${target}.selectFile([${files.map(file => js(testFile(file))).join(', ')}], { force: true });`],
    drag: (step, target) => [
      'cy.window().then((win) => {', '  const dataTransfer = new win.DataTransfer();',
      `  ${target}.trigger('dragstart', { dataTransfer });`,
      `  ${find(step, step.to)}.trigger('dragenter', { dataTransfer }).trigger('dragover', { dataTransfer }).trigger('drop', { dataTransfer });`, '});'
    ]
  };
  const answer = ({ kind, accepted, text }) => ({
    alert: [],
    confirm: [`cy.once('window:confirm', () => ${accepted});`],
    prompt: [`cy.window().then((win) => { cy.stub(win, 'prompt').returns(${accepted ? js(text) : 'null'}); });`]
  }[kind]);

  let currentPage = 0;
  steps.forEach((step, index) => {
    if (index > 0) body.add('');
    body.add(`// ${step.title}`);
    if (step.page < currentPage) {
      warnings.push('Cypress works in one tab, so steps that return to an earlier tab continue on the page that is open.');
      body.add('// Recorded in an earlier tab. Cypress has one tab, so check that the right page is open here.');
    }
    currentPage = step.page;
    if (step.kind === 'goto') body.add(`cy.visit(${js(step.url)});`);
    else if (step.kind === 'expectUrl') body.add(`cy.location('href').should('match', ${jsRegex(step.pattern)});`);
    else if (step.kind === 'expectText') body.add(`cy.contains(${js(step.value)}).should('be.visible');`);
    else if (step.kind === 'scroll') body.add("cy.scrollTo('bottom');");
    else if (!step.target) body.add(press(step));
    else {
      const target = find(step, step.target);
      (step.dialogs || []).forEach(dialog => body.add(answer(dialog)));
      if (step.response) body.add(`cy.intercept(${js(step.response.method)}, ${jsRegex(step.response.pattern)}).as('response${++responses}');`);
      if (step.opensPage) {
        if (step.target.opensTab) body.add('// Opens a new tab; Cypress has one tab, so open it here instead.', `${target}.invoke('removeAttr', 'target');`);
        else warnings.push('A step opens a new tab from a script. Cypress cannot follow it; use Playwright for this flow.');
      }
      body.add(actions[step.kind](step, target));
      if (step.response) body.add(`cy.wait('@response${responses}').its('response.statusCode').should('eq', ${step.response.status});`);
    }
    hovered = step.kind === 'hover';
    if (screenshots && ['goto', 'expectUrl'].includes(step.kind)) body.add(`cy.screenshot('step-${index + 1}');`);
  });

  const checks = renderAssertions(assertions, isTs ? 'cypress-typescript' : 'cypress').map(line => line.slice(2));
  const pages = objects.list();
  const ext = isTs ? 'ts' : 'js';
  return {
    path: `cypress/e2e/recorded.cy.${ext}`,
    body: [...body.list, ...checks],
    warnings: [...new Set(warnings)],
    code: [
      ...pages.map(({ className }) => `import { ${camel(className)} } from '../pages/${className}';`),
      ...(pages.length ? [''] : []),
      ...(secrets.length ? [`// Set before running: ${secrets.map(name => `CYPRESS_${name}`).join(', ')}`] : []),
      ...[...helpers].flatMap(name => HELPERS[name](isTs)),
      `it(${js(title)}, () => {`, ...body.list, ...(checks.length ? ['', ...checks] : []), '});', ''
    ].join('\n'),
    pages: pages.map(({ className, fields }) => ({
      path: `cypress/pages/${className}.${ext}`,
      code: [`export const ${camel(className)} = {`, ...fields.map(([name, code]) => `  get ${name}() { return ${code}; },`), '};', ''].join('\n')
    }))
  };
}
