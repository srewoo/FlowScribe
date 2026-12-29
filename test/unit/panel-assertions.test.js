const { renderAssertions, assertionPrompt, findMissingAssertions } = require('../../src/utils/panel-assertions.js');
const { hasBalancedDelimiters } = require('../../src/utils/script-validator.js');

const FRAMEWORKS = ['playwright', 'cypress', 'puppeteer', 'selenium'];
const TYPES = ['visible', 'hidden', 'enabled', 'disabled', 'text', 'value', 'attribute', 'count'];
const SELECTOR_TYPES = ['css', 'xpath', 'text', 'testid', 'role'];
const COMPARISONS = ['equals', 'contains', 'startsWith', 'endsWith', 'matches'];

const make = (overrides = {}) => ({
  selectorType: 'css', selector: '#pay', type: 'visible', value: null,
  attributeName: null, comparison: 'equals', ...overrides
});
const render = (overrides, framework = 'playwright') => renderAssertions([make(overrides)], framework).join('\n');

const parses = (code) => {
  // eslint-disable-next-line no-new-func
  new Function('page', 'expect', 'cy', 'assert', `return async () => {\n${code}\n}`);
};

describe('renderAssertions', () => {
  it.each(['playwright', 'cypress', 'puppeteer'])('%s: every combination is valid JavaScript, together in one test body', (framework) => {
    const all = TYPES.flatMap(type => SELECTOR_TYPES.flatMap(selectorType => COMPARISONS.map(comparison =>
      make({ type, selectorType, comparison, selector: '//a', attributeName: 'href', value: type === 'count' ? '2' : 'x' }))));
    expect(() => parses(renderAssertions(all, framework).join('\n'))).not.toThrow();
  });

  it.each(FRAMEWORKS)('%s: hostile text stays inside its string literal and comment', (framework) => {
    const nasty = `a"b'c\\d\`\${x}\n); evil(); //\u2028 evil()`;
    const code = renderAssertions([
      make({ type: 'text', value: nasty }),
      make({ type: 'visible', selectorType: 'text', selector: nasty }),
      make({ type: 'attribute', attributeName: nasty, value: nasty })
    ], framework).join('\n');
    expect(hasBalancedDelimiters(framework === 'selenium' ? code.replace(/^\s*#.*$/gm, '') : code)).toBe(true);
    const lines = code.split('\n');
    expect(lines.some(line => /^\s*(\); )?evil/.test(line))).toBe(false);
    // U+2028 is legal inside a string but would end a JavaScript comment.
    expect(lines.filter(line => /^\s*(\/\/|#)/.test(line)).join('')).not.toContain('\u2028');
    if (framework !== 'selenium') expect(() => parses(code)).not.toThrow();
  });

  it('uses Playwright matchers', () => {
    expect(render({ type: 'text', value: 'Pay  now' })).toContain('page.locator("#pay").first()).toHaveText("Pay now")');
    expect(render({ type: 'text', value: 'Pay', comparison: 'contains' })).toContain('.toContainText("Pay")');
    expect(render({ type: 'count', value: '3' })).toContain('page.locator("#pay")).toHaveCount(3)');
    expect(render({ type: 'attribute', attributeName: 'href', value: '/a.b', comparison: 'startsWith' }))
      .toContain('.toHaveAttribute("href", new RegExp("^/a\\\\.b"))');
  });

  it('treats a missing value as an empty field', () => {
    expect(render({ type: 'value' })).toContain('.toHaveValue("")');
    expect(render({ type: 'value' }, 'selenium')).toContain('== ""');
  });

  it('matches the test ids the picker can return, and native elements for roles', () => {
    const testid = render({ selectorType: 'testid', selector: 'buy' });
    ['data-testid', 'data-test', 'data-cy'].forEach(name => expect(testid).toContain(name));
    expect(render({ selectorType: 'role', selector: 'button' })).toContain(', button,');
    expect(render({ selectorType: 'role', selector: 'constructor' })).not.toContain('function');
  });

  it('returns nothing for missing, malformed or unsupported input', () => {
    expect(renderAssertions(undefined, 'playwright')).toEqual([]);
    expect(renderAssertions([null, make({ selector: '' }), make({ type: 'toString' })], 'playwright')).toEqual([]);
    expect(renderAssertions([make()], 'unknown')).toEqual([]);
  });
});

describe('assertionPrompt', () => {
  it('lists each check, and is empty without assertions', () => {
    expect(assertionPrompt([make({ type: 'text', value: 'Paid' })], 'cypress')).toContain('"Paid"');
    expect(assertionPrompt([], 'cypress')).toBe('');
  });
});

describe('findMissingAssertions', () => {
  it.each(FRAMEWORKS)('%s: accepts the code we ask for', (framework) => {
    const all = [
      make({ type: 'text', value: `It's "ok"\\ now` }), make({ selectorType: 'testid', selector: 'buy' }),
      make({ type: 'attribute', attributeName: 'href', value: '/a.b', comparison: 'contains' }), make({ type: 'value' })
    ];
    expect(findMissingAssertions(renderAssertions(all, framework).join('\n'), all)).toEqual([]);
  });
  it('accepts restyled code and names what was dropped', () => {
    const paid = make({ type: 'text', value: "It's paid" });
    expect(findMissingAssertions(`expect(page.locator('#pay')).toHaveText('It\\'s paid')`, [paid])).toEqual([]);
    expect(findMissingAssertions(`page.locator('#pay').click()`, [paid])).toEqual(['#pay text equals "It\'s paid"']);
    expect(findMissingAssertions('anything', undefined)).toEqual([]);
  });
});
