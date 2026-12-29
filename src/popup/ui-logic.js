/**
 * Pure panel logic: no DOM and no chrome APIs, so it can be unit-tested.
 */

/** What the recorder shows and which buttons it offers, primary first. */
export function getRecorderView({ isRecording, isPaused, actionCount }) {
  if (isRecording && isPaused) {
    return { state: 'paused', label: 'Paused', buttons: ['resume', 'stop'] };
  }
  if (isRecording) {
    return { state: 'recording', label: 'Recording', buttons: ['stop', 'pause'] };
  }
  if (actionCount > 0) {
    return { state: 'complete', label: 'Recording complete', buttons: ['generate', 'start'] };
  }
  return { state: 'idle', label: 'Ready to record', buttons: ['start'] };
}

/**
 * While recording, a field's action is updated as the user types. Copy newer
 * values into the panel's list, so editing the list never saves an old value.
 * Returns true when something changed.
 */
export function applyNewerValues(actions, storedActions) {
  const stored = new Map(storedActions.map(action => [action.id, action]));
  let changed = false;
  actions.forEach(action => {
    const latest = action.id != null && stored.get(action.id);
    if (!latest || latest.value === action.value) return;
    Object.assign(action, latest);
    changed = true;
  });
  return changed;
}

/** Map a stored session status to the panel's flags. Paused is still an open recording. */
export function getSessionFlags(status) {
  return {
    isRecording: status === 'recording' || status === 'paused',
    isPaused: status === 'paused'
  };
}

/** Elapsed time to show for a session, frozen while it is paused or finished. */
export function getElapsed(session, now = Date.now()) {
  if (!session?.startTime) return 0;
  const end = {
    recording: now,
    paused: session.pausedTime
  }[session.status] ?? session.endTime;
  return end ? Math.max(0, end - session.startTime) : 0;
}

export function formatDuration(ms) {
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const pad = (n) => String(n).padStart(2, '0');
  const clock = `${pad(Math.floor(totalSeconds / 60) % 60)}:${pad(totalSeconds % 60)}`;
  return hours > 0 ? `${hours}:${clock}` : clock;
}

export function pluralize(count, noun) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

/** Returns { fieldName: message }; an empty object means the assertion is valid. */
export function validateAssertion({ selector, type, value, attributeName, comparison }) {
  const errors = {};
  if (!selector) errors.selector = 'Pick an element or enter a selector.';
  if (type === 'attribute' && !attributeName) {
    errors.attributeName = 'Enter the attribute to check, for example href.';
  }
  if (type === 'text' && !value) errors.value = 'Enter the text you expect to see.';
  if (type === 'count' && !/^\d+$/.test(value || '')) {
    errors.value = 'Enter a whole number, 0 or more.';
  }
  const usesComparison = ['text', 'value', 'attribute'].includes(type);
  if (usesComparison && comparison === 'matches' && value) {
    try {
      new RegExp(value);
    } catch {
      errors.value = 'This is not a valid regular expression.';
    }
  }
  return errors;
}

/** Put a removed item back where it was, without disturbing items added since. */
export function restoreAt(list, item, index) {
  const next = [...list];
  next.splice(Math.min(index, next.length), 0, item);
  return next;
}
