import {
  getRecorderView, getSessionFlags, getElapsed, formatDuration, pluralize, validateAssertion, restoreAt, applyNewerValues
} from '../../src/popup/ui-logic.js';

describe('getRecorderView', () => {
  const view = (isRecording, isPaused, actionCount) => getRecorderView({ isRecording, isPaused, actionCount });

  test.each([
    ['idle', view(false, false, 0), ['start']],
    ['recording', view(true, false, 3), ['stop', 'pause']],
    ['recording', view(true, false, 0), ['stop', 'pause']],
    ['paused', view(true, true, 3), ['resume', 'stop']],
    ['complete', view(false, false, 3), ['generate', 'start']]
  ])('%s offers the right buttons, primary first', (state, result, buttons) => {
    expect(result.state).toBe(state);
    expect(result.buttons).toEqual(buttons);
  });

  test('a stored paused session can be resumed after the panel is reopened', () => {
    const result = getRecorderView({ ...getSessionFlags('paused'), actionCount: 2 });
    expect(result.buttons[0]).toBe('resume');
  });
});

test('getSessionFlags treats completed sessions as not recording', () => {
  expect(getSessionFlags('completed')).toEqual({ isRecording: false, isPaused: false });
});

describe('getElapsed', () => {
  test('runs while recording', () => {
    expect(getElapsed({ status: 'recording', startTime: 1000 }, 5000)).toBe(4000);
  });
  test('freezes while paused, even with a later clock', () => {
    expect(getElapsed({ status: 'paused', startTime: 1000, pausedTime: 3000 }, 9000)).toBe(2000);
  });
  test('uses the end time once finished', () => {
    expect(getElapsed({ startTime: 1000, endTime: 4000 }, 9000)).toBe(3000);
  });
  test('is zero when the length is unknown', () => {
    expect(getElapsed(null)).toBe(0);
    expect(getElapsed({ timestamp: 1000 }, 9000)).toBe(0);
    expect(getElapsed({ startTime: 1000 }, 9000)).toBe(0);
  });
});

test.each([[0, '00:00'], [65000, '01:05'], [3661000, '1:01:01']])('formatDuration(%i)', (ms, expected) => {
  expect(formatDuration(ms)).toBe(expected);
});

test('pluralize', () => {
  expect([0, 1, 2].map(n => pluralize(n, 'action'))).toEqual(['0 actions', '1 action', '2 actions']);
});

describe('validateAssertion', () => {
  const base = { selector: '#a', type: 'visible', value: '', attributeName: '', comparison: 'equals' };
  const fields = (over) => Object.keys(validateAssertion({ ...base, ...over }));

  test.each([
    [{}, []],
    [{ selector: '' }, ['selector']],
    [{ type: 'text' }, ['value']],
    [{ type: 'value' }, []],
    [{ type: 'attribute' }, ['attributeName']],
    [{ type: 'count', value: '0' }, []],
    [{ type: 'count', value: '' }, ['value']],
    [{ type: 'count', value: '-1' }, ['value']],
    [{ type: 'count', value: '1.5' }, ['value']],
    [{ type: 'text', value: '(', comparison: 'matches' }, ['value']],
    [{ type: 'text', value: '^a', comparison: 'matches' }, []]
  ])('%j', (over, expected) => {
    expect(fields(over)).toEqual(expected);
  });
});

describe('restoreAt', () => {
  test('puts the item back without mutating the list', () => {
    const list = ['a', 'c'];
    expect(restoreAt(list, 'b', 1)).toEqual(['a', 'b', 'c']);
    expect(list).toEqual(['a', 'c']);
  });
  test('clamps when the list has shrunk since', () => {
    expect(restoreAt([], 'x', 5)).toEqual(['x']);
  });
});

describe('applyNewerValues', () => {
  it('updates changed fields only and keeps the panel order', () => {
    const actions = [{ id: 'a', value: 'h' }, { id: 'b', value: 'same' }, { value: 'no id' }];
    expect(applyNewerValues(actions, [{ id: 'b', value: 'same' }, { id: 'a', value: 'hello' }, { value: 'other' }])).toBe(true);
    expect(actions).toEqual([{ id: 'a', value: 'hello' }, { id: 'b', value: 'same' }, { value: 'no id' }]);
    expect(applyNewerValues(actions, [{ id: 'a', value: 'hello' }])).toBe(false);
  });
});
