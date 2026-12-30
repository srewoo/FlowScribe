import flows from '../fixtures/recorded-flows.json';
import { findRisks } from '../../src/background/generate.js';
import { buildSteps, pathPattern, urlPattern } from '../../src/generators/steps.js';

const target = (name) => ({ kind: 'text', tag: 'input', name, field: name, locators: [{ by: 'css', value: `#${name}` }], shadow: [] });
const at = (timestamp, action) => ({ tabId: 1, url: 'https://shop.dev/', timestamp, id: `${timestamp}`, ...action });
const open = at(0, { type: 'navigation' });
const kinds = (actions, options) => buildSteps(actions, options).steps.map(step => step.kind);

describe('buildSteps on real recordings', () => {
  it('keeps one step per thing the user did, in order', () => {
    const { steps, secrets, files } = buildSteps(flows.controls.actions, flows.controls);
    const count = (kind) => steps.filter(step => step.kind === kind).length;
    expect(steps[0].kind).toBe('goto');
    expect(count('goto')).toBe(1);
    expect(['upload', 'hover', 'drag', 'dblclick', 'rightclick', 'press'].map(count)).toEqual([1, 1, 1, 1, 1, 1]);
    expect(steps.filter(step => step.dialogs)).toHaveLength(2);
    expect(steps.filter(step => step.response).map(step => step.title)).toEqual(['Click "Sign in"', 'Click "Finish"']);
    expect(secrets).toEqual(['TEST_PASSWORD']);
    expect(files).toEqual(['report.txt']);
  });

  it('follows the tab a link opened, and comes back', () => {
    const { steps } = buildSteps(flows.tabs.actions, flows.tabs);
    expect(steps.filter(step => step.opensPage === 1)).toHaveLength(1);
    expect(steps.map(step => step.page).filter((page, i, all) => page !== all[i - 1])).toEqual([0, 1, 0]);
    expect(steps.some(step => step.isNewTab)).toBe(false);
  });
});

describe('buildSteps', () => {
  it('drops the click that only focused a field, and joins typing in it', () => {
    const email = target('email');
    expect(kinds([open, at(1, { type: 'click', target: email }), at(2, { type: 'input', target: email, value: 'a' }), at(3, { type: 'input', target: email, value: 'ab' })]))
      .toEqual(['goto', 'fill']);
  });

  it('checks a page the last click led to, but opens one the user typed in', () => {
    const click = at(100, { type: 'click', target: target('go') });
    const next = (time) => at(time, { type: 'navigation', url: 'https://shop.dev/cart' });
    expect(kinds([open, click, next(900)])).toEqual(['goto', 'click', 'expectUrl']);
    expect(kinds([open, click, next(60000)])).toEqual(['goto', 'click', 'goto']);
  });

  it('opens the page the Back button led to, even right after a click', () => {
    const click = at(100, { type: 'click', target: target('go') });
    const cart = at(900, { type: 'navigation', url: 'https://shop.dev/cart' });
    const back = at(1500, { type: 'navigation', viaHistory: true });
    expect(kinds([open, click, cart, back])).toEqual(['goto', 'click', 'expectUrl', 'goto']);
  });

  it('keeps only the last page of a redirect', () => {
    const { steps } = buildSteps([open, at(10, { type: 'click', target: target('go') }),
      at(100, { type: 'navigation', url: 'https://shop.dev/auth' }), at(300, { type: 'navigation', url: 'https://shop.dev/home' })]);
    expect(steps.map(step => step.url)).toEqual(['https://shop.dev/', 'https://shop.dev/', 'https://shop.dev/home']);
  });

  it('never carries a masked value into a step', () => {
    const { steps } = buildSteps([open, at(1, { type: 'input', target: target('accessToken'), sensitive: true, value: '***MASKED***' })]);
    expect(steps[1]).toMatchObject({ kind: 'fill', secret: 'TEST_ACCESS_TOKEN' });
    expect(steps[1]).not.toHaveProperty('value');
  });

  it('accepts nothing', () => {
    expect(buildSteps(undefined).steps).toEqual([]);
    expect(buildSteps([null]).steps).toEqual([]);
  });
});

describe('address patterns', () => {
  it.each([
    ['https://x.dev/orders/48213/edit', '/orders/\\d+/edit'],
    ['https://x.dev/u/3f2504e0-4f89-11d3-9a0c-0305e82c3301', '/u/[^/]+'],
    ['https://x.dev/blog/my-long-article-title', '/blog/my-long-article-title'],
    ['https://x.dev/a.b', '/a\\.b']
  ])('%s', (url, pattern) => expect(pathPattern(url)).toBe(pattern));

  it('the home page does not match every page', () => {
    const home = new RegExp(urlPattern('https://x.dev/'));
    expect(home.test('https://x.dev/?a=1')).toBe(true);
    expect(home.test('https://x.dev/cart')).toBe(false);
  });
});

it('warns about a click that repeats the one before, and about a missing sign-in', () => {
  const click = (time, name) => at(time, { type: 'click', target: target(name) });
  const risks = findRisks(buildSteps([open, click(1, 'team'), click(900, 'team'), click(1800, 'save')]));
  expect(risks).toHaveLength(2);
  expect(risks[0]).toMatch(/twice in a row: "team"\./);
  expect(findRisks(buildSteps(flows.controls.actions, flows.controls))).toEqual([]);
});
