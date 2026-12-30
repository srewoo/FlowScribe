/**
 * selenium-python.js: Selenium 4 with Python's built-in unittest.
 */
import { renderAssertions } from '../utils/panel-assertions.js';
import { dq, pascal } from './emit-utils.js';
import { KEY_NAMES, PICKED, walkSteps } from './selenium.js';

const snake = (name) => name.replace(/([a-z\d])([A-Z])/g, '$1_$2').toLowerCase();
const KEYWORDS = new Set(['and', 'as', 'class', 'def', 'del', 'for', 'from', 'global', 'if', 'import', 'in', 'is', 'not', 'or', 'pass', 'return', 'try', 'while', 'with']);
const fieldName = (name) => (KEYWORDS.has(snake(name)) ? `${snake(name)}_` : snake(name));
const upload = (files) => files.map(file => `test_file(${dq(file)})`).join(' + "\\n" + ');
const text = ({ secret, value }) => (secret ? `os.environ[${dq(secret)}]` : dq(value));
const keys = (key) => key.split('+').map(part => `Keys.${part === 'Shift' ? 'SHIFT' : KEY_NAMES[part]}`).join(', ');

const chain = (at, method) => `self.act(${at}, lambda e: ActionChains(self.driver).${method}(e).perform())`;
const ACTIONS = {
  click: (_, at) => `self.act(${at}, lambda e: e.click())`,
  dblclick: (_, at) => chain(at, 'double_click'),
  rightclick: (_, at) => chain(at, 'context_click'),
  hover: (_, at) => chain(at, 'move_to_element'),
  fill: (step, at) => (PICKED.has(step.target.type) ? `self.set_value(${at}, ${text(step)})` : `self.fill(${at}, ${text(step)})`),
  check: ({ checked }, at) => `self.act(${at}, lambda e: e.is_selected() == ${checked ? 'True' : 'False'} or e.click())`,
  select: ({ target, values, labels }, at) => {
    const [method, options] = values.every(Boolean) ? ['select_by_value', values] : ['select_by_visible_text', labels];
    const lines = options.map(option => `self.act(${at}, lambda e: Select(e).${method}(${dq(option)}))`);
    return target.type === 'select-multiple' ? [`self.act(${at}, lambda e: Select(e).deselect_all())`, ...lines] : lines;
  },
  upload: ({ files }, at) => `self.wait.until(lambda d: self.find(*${at})).send_keys(${upload(files)})`,
  press: ({ key }, at) => `self.act(${at}, lambda e: e.send_keys(${keys(key)}))`,
  drag: (_, at, to) => `self.act(${at}, lambda e: ActionChains(self.driver).move_to_element(e).drag_and_drop(e, self.find(*${to})).perform())`
};

const syntax = {
  comment: '#',
  reference: (className, field) => `${className}.${fieldName(field)}`,
  locator: (kind, value, hosts) => `(By.${kind === 'css' ? 'CSS_SELECTOR' : 'XPATH'}, ${[value, ...hosts].join(', ')})`,
  switchTab: (page) => `self.driver.switch_to.window(tabs[${page}])`,
  rememberTab: ['self.wait.until(lambda d: len(d.window_handles) > len(tabs), "No new tab opened")',
    'tabs.append(next(handle for handle in self.driver.window_handles if handle not in tabs))'],
  enterFrame: (at) => `self.wait.until(EC.frame_to_be_available_and_switch_to_it(${at}))`,
  leaveFrame: 'self.driver.switch_to.default_content()',
  dialog: ({ kind, accepted, text: answer }) => [
    'dialog = self.wait.until(EC.alert_is_present())',
    ...(kind === 'prompt' && accepted ? [`dialog.send_keys(${dq(answer)})`] : []),
    `dialog.${accepted ? 'accept' : 'dismiss'}()`
  ],
  action: (step, at, to) => ACTIONS[step.kind](step, at, to),
  page: (step) => ({
    goto: () => [
      ...(step.isNewTab ? ['self.driver.switch_to.new_window("tab")', 'tabs.append(self.driver.current_window_handle)'] : []),
      `self.driver.get(${dq(step.url)})`
    ],
    expectUrl: () => `self.wait.until(EC.url_matches(${dq(step.pattern)}), ${dq(step.title)})`,
    expectText: () => `self.wait.until(lambda d: ${dq(step.value)} in d.find_element(By.TAG_NAME, "body").text, ${dq(step.title)})`,
    scroll: () => 'self.driver.execute_script("window.scrollTo(0, document.documentElement.scrollHeight)")',
    press: () => `self.driver.switch_to.active_element.send_keys(${keys(step.key)})`
  }[step.kind]()),
  screenshot: (file) => `self.driver.save_screenshot(${dq(file)})`
};

const TEST_FILE = `
def test_file(name):
    return str(Path(__file__).resolve().parent.parent / "test-files" / name)

`;

const SETUP = `    def setUp(self):
        options = webdriver.ChromeOptions()
        options.add_argument("--window-size=1280,900")
        if os.environ.get("HEADLESS"):
            options.add_argument("--headless=new")
        self.driver = webdriver.Chrome(options=options)
        self.addCleanup(self.driver.quit)
        self.wait = WebDriverWait(self.driver, 10, ignored_exceptions=RETRY)

    def find(self, by, value, *shadow_hosts):
        root = self.driver
        for host in shadow_hosts:
            root = root.find_element(By.CSS_SELECTOR, host).shadow_root
        return root.find_element(by, value)

    def act(self, locator, action):
        """Retry until the element is ready, so a slow page does not fail the test."""
        def attempt(_):
            element = self.find(*locator)
            # A styled checkbox is often transparent: usable, but not "displayed".
            can_be_seen = element.is_displayed() or element.get_attribute("type") in ("checkbox", "radio")
            if not (can_be_seen and element.is_enabled()):
                return False
            action(element)
            return True
        self.wait.until(attempt, f"Element was not ready: {locator}")
`;

const FILL = `
    def fill(self, locator, text):
        def type_text(element):
            element.clear()
            element.send_keys(text)
        self.act(locator, type_text)
`;

const SET_VALUE = `
    def set_value(self, locator, value):
        """Dates, sliders and colours: typing them depends on the computer's language."""
        self.act(locator, lambda e: self.driver.execute_script(
            "Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(arguments[0], arguments[1]);"
            "['input', 'change'].forEach(type => arguments[0].dispatchEvent(new Event(type, {bubbles: true})));", e, value))
`;

export function emitSeleniumPython({ steps, secrets }, { pageObjects = false, screenshots = false, assertions = [], title }) {
  const { body, pages, warnings, usesTabs } = walkSteps(steps, syntax, { pageObjects, screenshots });
  const checks = renderAssertions(assertions, 'selenium');
  const all = [...body, ...checks].join('\n');
  const has = (part) => all.includes(part);
  const fileName = (className) => snake(className);

  const code = [
    'import os',
    ...(has('re.search(') ? ['import re'] : []),
    'import unittest',
    ...(has('test_file(') ? ['from pathlib import Path'] : []),
    '', 'from selenium import webdriver',
    'from selenium.common.exceptions import (', '    ElementClickInterceptedException, ElementNotInteractableException, InvalidElementStateException,',
    '    NoSuchElementException, NoSuchShadowRootException, StaleElementReferenceException)',
    ...(has('ActionChains(') ? ['from selenium.webdriver import ActionChains'] : []),
    'from selenium.webdriver.common.by import By',
    ...(has('Keys.') ? ['from selenium.webdriver.common.keys import Keys'] : []),
    ...(has('EC.') ? ['from selenium.webdriver.support import expected_conditions as EC'] : []),
    ...(has('Select(') ? ['from selenium.webdriver.support.ui import Select'] : []),
    'from selenium.webdriver.support.ui import WebDriverWait',
    ...(pages.length ? ['', ...pages.map(({ className }) => `from pages.${fileName(className)} import ${className}`)] : []),
    '',
    ...(secrets.length ? [`# Set before running: ${secrets.join(', ')}`] : []),
    'RETRY = (', '    ElementClickInterceptedException, ElementNotInteractableException, InvalidElementStateException,',
    '    NoSuchElementException, NoSuchShadowRootException, StaleElementReferenceException)', '',
    has('test_file(') ? TEST_FILE : '',
    `class ${pascal(title) || 'Recorded'}Test(unittest.TestCase):`,
    SETUP + (has('self.fill(') ? FILL : '') + (has('self.set_value(') ? SET_VALUE : ''),
    '    def test_recorded_flow(self):',
    ...(usesTabs ? ['        tabs = [self.driver.current_window_handle]', ''] : []),
    ...body,
    ...(checks.length ? ['', '        wait = self.wait', ...checks] : []),
    '', '', 'if __name__ == "__main__":', '    unittest.main()', ''
  ].join('\n');

  return {
    path: 'tests/test_recorded.py', code, warnings, body: [...body, ...checks],
    pages: pages.map(({ className, fields }) => ({
      path: `pages/${fileName(className)}.py`,
      code: ['from selenium.webdriver.common.by import By', '', '', `class ${className}:`,
        ...fields.map(([name, locator]) => `    ${fieldName(name)} = ${locator}`), ''].join('\n')
    }))
  };
}
