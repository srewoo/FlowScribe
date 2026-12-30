/**
 * private-values.js: swaps typed values and address parameters for placeholders
 * before a script is sent to an AI provider, and puts them back afterwards.
 */
import { describeStep } from '../generators/index.js';

export function hideValues(steps) {
  const values = new Map(); // placeholder -> real value
  const hide = (value) => {
    if (!value) return value;
    const existing = [...values].find(([, known]) => known === value);
    if (existing) return existing[0];
    const placeholder = `PRIVATE_VALUE_${values.size + 1}_`;
    values.set(placeholder, value);
    return placeholder;
  };
  const hideAddress = (url) => {
    const at = url.search(/[?#]/);
    return at === -1 ? url : url.slice(0, at + 1) + hide(url.slice(at + 1));
  };

  const hidden = steps.map(step => {
    const copy = { ...step };
    if (['fill', 'expectText'].includes(step.kind) && step.value !== undefined) copy.value = hide(step.value);
    if (step.kind === 'goto') copy.url = hideAddress(step.url);
    if (step.dialogs) copy.dialogs = step.dialogs.map(dialog => ({ ...dialog, text: hide(dialog.text) }));
    copy.title = describeStep(copy).replace(/\s+/g, ' ').slice(0, 120);
    return copy;
  });
  return { steps: hidden, values };
}

/** Values return inside string literals, so both quote styles are escaped. */
export function restoreValues(code, values) {
  const escape = (value) => JSON.stringify(value).slice(1, -1).replace(/'/g, "\\'");
  return [...values].reduce((text, [placeholder, value]) => text.split(placeholder).join(escape(value)), code);
}
