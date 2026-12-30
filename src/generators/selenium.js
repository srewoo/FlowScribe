/**
 * selenium.js: the parts of a Selenium test that do not depend on the language.
 * Each language supplies its syntax in selenium-python.js or selenium-java.js.
 */
import { attributeCss, dq, Lines, PageObjects, toXPath, translate } from './emit-utils.js';

const css = (value) => ({ kind: 'css', value });
const xpath = (locator) => { const value = toXPath(locator); return value && { kind: 'xpath', value }; };
const outsideShadow = (build) => (locator, target) => (target.shadow.length ? null : build(locator));

const DIALECT = {
  testid: outsideShadow(({ attr, value }) => css(attributeCss(attr, value))),
  placeholder: outsideShadow(({ value }) => css(attributeCss('placeholder', value))),
  text: outsideShadow(xpath),
  within: outsideShadow(xpath),
  css: ({ value }) => css(value)
};

/** Inputs whose value comes from a picker or slider; typing into them depends on the computer's language. */
export const PICKED = new Set(['date', 'time', 'month', 'week', 'datetime-local', 'range', 'color']);
export const KEY_NAMES = { Enter: 'ENTER', Escape: 'ESCAPE', Tab: 'TAB', ArrowUp: 'ARROW_UP', ArrowDown: 'ARROW_DOWN', ArrowLeft: 'ARROW_LEFT', ArrowRight: 'ARROW_RIGHT' };

/**
 * @param {object} syntax see selenium-python.js
 * @returns {{body: string[], pages: object[], warnings: string[], usesTabs: boolean}}
 */
export function walkSteps(steps, syntax, { pageObjects, screenshots }) {
  const body = new Lines('        ');
  const objects = new PageObjects(pageObjects, syntax.reference);
  const locate = (step, target) => {
    const { kind, value } = translate(target, DIALECT);
    return objects.use(step, target, syntax.locator(kind, dq(value), kind === 'css' ? target.shadow.map(dq) : []));
  };
  let current = 0;

  steps.forEach((step, index) => {
    if (index > 0) body.add('');
    body.add(`${syntax.comment} ${step.title}`);
    if (step.page !== current && !step.isNewTab) body.add(syntax.switchTab(step.page));
    current = step.page;

    if (step.target) {
      const at = locate(step, step.target);
      step.target.frame.forEach(frame => body.add(syntax.enterFrame(syntax.locator('css', dq(frame), []))));
      body.add(syntax.action(step, at, step.to && locate(step, step.to)));
      (step.dialogs || []).forEach(dialog => body.add(syntax.dialog(dialog)));
      if (step.target.frame.length) body.add(syntax.leaveFrame);
      if (step.opensPage) body.add(syntax.rememberTab);
    } else {
      body.add(syntax.page(step));
    }
    if (screenshots && ['goto', 'expectUrl'].includes(step.kind)) body.add(syntax.screenshot(`step-${index + 1}.png`));
  });

  return {
    body: body.list,
    pages: objects.list(),
    usesTabs: steps.some(step => step.page > 0),
    warnings: steps.some(step => step.response)
      ? ['Selenium cannot read network responses, so the recorded response checks are left out.'] : []
  };
}
