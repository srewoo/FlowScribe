import { isSecretName } from '../../src/content/element-info.js';
import { buildSteps } from '../../src/generators/steps.js';
import { isWorthChecking } from '../../src/network/network-recorder.js';
import * as SessionActions from '../../src/utils/session-actions.js';

describe('isSecretName', () => {
  it.each(['password', 'newPassword', 'user_pwd', 'card-number', 'cvv', 'one time code', 'API key', 'apiKey', 'accessToken', 'PIN'])('masks %s', (name) => expect(isSecretName(name)).toBe(true));
  it.each(['shipping', 'opinion', 'compass', 'passenger', 'discard number', 'email', '', undefined])('records %s', (name) => expect(isSecretName(name)).toBe(false));
});

describe('isWorthChecking', () => {
  const request = { method: 'POST', url: 'https://api.shop.dev/orders', initiator: 'https://www.shop.dev' };
  it('takes requests that change data on the same site', () => {
    expect(isWorthChecking(request)).toBe(true);
    expect(isWorthChecking({ ...request, method: 'DELETE', initiator: undefined })).toBe(true);
  });
  it.each([{ method: 'GET' }, { url: 'https://api.shop.dev/analytics' }, { url: 'https://o1.ingest.sentry.io/x' }, { initiator: 'https://other.com' }])('skips %o', (change) => expect(isWorthChecking({ ...request, ...change })).toBe(false));
});

describe('session actions', () => {
  const store = () => ({ sessions: new Map([['s', { id: 's', tabId: 1, actions: [{ id: 'a', value: '1' }] }]]), activeSessionsByTab: new Map([[1, 's']]), currentSessionId: 's' });
  const list = ({ sessions }) => sessions.get('s').actions;

  it('adds, updates and replaces', () => {
    const state = store();
    expect(SessionActions.appendAction(state, { id: 'b' }, 1)).toBe(true);
    SessionActions.updateAction(state, { id: 'a', value: '2' }, 1);
    expect(list(state)).toEqual([{ id: 'a', value: '2' }, { id: 'b' }]);
    expect(SessionActions.replaceActions(state, 'nonsense')).toBe(false);
    SessionActions.replaceActions(state, []);
    expect(list(state)).toEqual([]);
  });
  it('refuses a tab outside the recording', () => {
    const state = store();
    expect(SessionActions.appendAction(state, { id: 'x' }, 99)).toBe(false);
    expect(list(state)).toHaveLength(1);
  });
});

describe('recordings saved by version 5.0', () => {
  const element = (tagName, extra) => ({ tagName, attributes: {}, cssSelector: tagName.toLowerCase(), ...extra });
  const old = (type, el, extra) => ({ type, element: el, url: 'https://x.dev/', timestamp: 1, ...extra });

  it('still become steps, with masked values as secrets', () => {
    const { steps, secrets } = buildSteps([
      { type: 'navigate', url: 'https://x.dev/', timestamp: 0 },
      old('input', element('INPUT', { type: 'password', name: 'password' }), { value: '***MASKED***' }),
      old('change', element('SELECT', { type: 'select-one', name: 'plan' }), { value: 'pro' }),
      old('click', element('BUTTON', { textContent: ' Sign  in ' })),
      old('submit', element('FORM'))
    ]);
    expect(steps.map(step => step.kind)).toEqual(['goto', 'fill', 'select', 'click']);
    expect(secrets).toEqual(['TEST_PASSWORD']);
    expect(steps[3].target.locators[0]).toEqual({ by: 'text', tag: 'button', value: 'Sign in' });
  });

  const titles = (actions) => buildSteps(actions).steps.map(step => step.title);
  const save = element('BUTTON', { textContent: 'Save' });

  it('count a click that was saved twice once, and keep a real second click', () => {
    expect(titles([old('click', save), old('click', save, { timestamp: 3 })])).toEqual(['Open https://x.dev/', 'Click "Save"']);
    expect(titles([old('click', save), old('click', save, { timestamp: 120 })])).toHaveLength(3);
  });
  it('get back a page change that was not saved, once', () => {
    const next = old('click', save, { url: 'https://x.dev/settings?tab=1', timestamp: 9000 });
    const page = { type: 'navigation', url: 'https://x.dev/settings', timestamp: 100 };
    const expected = ['Open https://x.dev/', 'Click "Save"', 'Page is /settings', 'Click "Save"'];
    expect(titles([old('click', save), next])).toEqual(expected);
    expect(titles([old('click', save), page, next])).toEqual(expected);
    expect(titles([old('click', save), { ...next, url: 'https://x.dev/?tab=2' }])).toHaveLength(3);
  });
});
