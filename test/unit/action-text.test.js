import flows from '../fixtures/recorded-flows.json';
import { applyEdit, describeAction, describeLocator, editableFields, formatUrl, placeAt } from '../../src/popup/action-text.js';

const actions = flows.controls.actions;
const typed = actions.find(action => action.type === 'input' && !action.sensitive);
const password = actions.find(action => action.sensitive);

it('describes every recorded action and locator in words', () => {
  actions.forEach(action => {
    expect(describeAction(action)).toMatch(/^[A-Z].{3,}/);
    (action.target?.locators || []).forEach(locator => expect(describeLocator(locator)).toMatch(/^[A-Z].*: .+|^Row with/));
  });
});

it('a masked value cannot be edited', () => {
  expect(editableFields(typed).value).toBe(true);
  expect(editableFields(password).value).toBe(false);
});

it('an edit returns a copy with the chosen locator first', () => {
  const action = actions.find(({ target }) => target?.locators.length > 1);
  const before = JSON.stringify(action);
  const edited = applyEdit(action, { locatorIndex: 1, value: 'new' });
  expect(edited.target.locators[0]).toEqual(action.target.locators[1]);
  expect(edited.target.locators).toHaveLength(action.target.locators.length);
  expect(edited.value).toBe('new');
  expect(JSON.stringify(action)).toBe(before);
});

describe('placeAt', () => {
  it('moves a step and gives it the page of the step before it', () => {
    const list = flows.tabs.actions;
    const other = list.findIndex(({ tabId }) => tabId !== list[0].tabId);
    const moved = placeAt(list, list[1], other);
    expect(moved).toHaveLength(list.length);
    expect(moved[other].id).toBe(list[1].id);
    expect(moved[other].tabId).toBe(moved[other - 1].tabId);
  });
  it('an edit in place keeps the time and the position', () => {
    expect(placeAt(actions, { ...actions[3], value: 'x' }, 3)[3]).toEqual({ ...actions[3], value: 'x' });
  });
  it('adds a new step', () => {
    const added = placeAt(actions, { id: 'new', type: 'expectText', value: 'Hi' }, actions.length);
    expect(added.at(-1)).toMatchObject({ id: 'new', tabId: actions.at(-1).tabId });
  });
});

it('formatUrl leaves out parameters', () => {
  expect(formatUrl('https://x.dev/a?token=1#b')).toBe('x.dev/a');
  expect(formatUrl('')).toBe('Unknown URL');
});
