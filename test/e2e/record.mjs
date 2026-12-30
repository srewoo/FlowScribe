/**
 * record.js: uses the test site in Chrome with the built extension recording,
 * the way a person would, and returns what was recorded.
 */
import path from 'node:path';
import puppeteer from 'puppeteer';
import { NOTES } from './app.mjs';

const EXTENSION = path.resolve(import.meta.dirname, '../../dist-chrome');
const pause = (ms) => new Promise(resolve => setTimeout(resolve, ms));

/** @param {object} [options] extra launch options */
export async function openBrowser(options = {}) {
  const browser = await puppeteer.launch({ enableExtensions: [EXTENSION], ...options, defaultViewport: { width: 1100, height: 1000 } });
  const worker = await browser.waitForTarget(target => target.type() === 'service_worker' && target.url().endsWith('/background.js'));
  const panel = await browser.newPage();
  await panel.goto(worker.url().replace('background.js', 'popup.html'));
  const send = (message) => panel.evaluate(async (m) => {
    const reply = await chrome.runtime.sendMessage(m);
    if (!reply?.success) throw new Error(reply?.error || `No answer to ${m.type}`);
    return reply;
  }, message);
  const tabIdOf = (url) => panel.evaluate(async (u) => (await chrome.tabs.query({})).find(tab => tab.url.startsWith(u)).id, url);
  return { browser, panel, send, tabIdOf };
}

const typeInto = async (page, selector, text) => { await page.click(selector); await page.keyboard.type(text); };

export async function signIn(page) {
  await typeInto(page, '[name=email]', 'ana@example.com');
  await typeInto(page, '[name=password]', 's3cret!"\'');
  await page.click('[name=remember]');
  await Promise.all([page.waitForNavigation(), page.click('form button')]);
  await pause(300);
}

const setNative = (page, selector, value) => page.$eval(selector, (el, v) => {
  el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}, value);

export async function useEveryControl(page, uploadFile) {
  await page.select('[name=plan]', 'pro');
  await page.select('[name=teams]', 'qa', 'ops');
  await page.click('[name=size][value=l]');
  await page.click('label ::-p-text(Styled option)');
  await page.click('[name=clear]');
  await page.click('[name=notes]');
  await page.keyboard.type(NOTES);
  await setNative(page, '[name=date]', '2026-03-09');
  await setNative(page, '[name=volume]', '7');
  await typeInto(page, '[name=search]', 'red shoes');
  await page.keyboard.press('Enter');
  const [chooser] = await Promise.all([page.waitForFileChooser(), page.click('[name=file]')]);
  await chooser.accept([uploadFile]);
  await page.click('[aria-label=Favourite] svg path');
  await page.click('.pick div');
  await page.click('[role=option]:nth-child(2) span');
  await page.click('tr:nth-child(2) button');
  await page.hover('.menu span');
  await pause(500);
  await page.click('.menu a');
  await page.mouse.move(1, 1); // closes the menu, which moves everything below it
  await page.hover('#card');
  await page.mouse.down();
  await page.hover('#zone');
  await page.mouse.up();
  await pause(200);
  const frame = await (await page.$('iframe')).contentFrame();
  await frame.click('button');
  await page.click('fancy-box >>> button');
  await page.click('#dbl', { count: 2 });
  await page.click('#ctx', { button: 'right' });
  page.once('dialog', dialog => dialog.accept());
  await page.click('#ask');
  page.once('dialog', dialog => dialog.accept('New "name"'));
  await page.click('#rename');
  await page.click('#finish');
  await page.waitForFunction(() => document.querySelector('#result').textContent);
  return page.$eval('#result', el => el.textContent);
}

async function visitAnotherTab(browser, page) {
  const [popup] = await Promise.all([new Promise(resolve => page.once('popup', resolve)), page.click('a[target=_blank]')]);
  await popup.waitForSelector('button');
  await pause(500);
  await popup.click('button');
  await page.bringToFront();
  await page.click('#dbl', { count: 2 });
  await pause(200);
  await popup.close();
  await page.goBack(); // to the sign-in page
  await page.click('::-p-text(Cancel)');
}

/** @returns {Promise<{actions: object[], networkRequests: object[]}>} */
async function record({ browser, send, tabIdOf }, url, use) {
  const page = await browser.newPage();
  await page.goto(url);
  const tabId = await tabIdOf(url);
  await send({ type: 'START_RECORDING_SESSION', tabId });
  await pause(200);
  await signIn(page);
  await use(page);
  await pause(300);
  const { session } = await send({ type: 'STOP_RECORDING_SESSION' });
  await page.close();
  return { actions: session.actions, networkRequests: session.networkRequests };
}

export async function recordFlows(context, url, uploadFile) {
  let result = '';
  const controls = await record(context, url, async (page) => { result = await useEveryControl(page, uploadFile); });
  if (result !== 'Everything saved') throw new Error(`The site was not used correctly while recording: ${result}`);
  const tabs = await record(context, url, page => visitAnotherTab(context.browser, page));
  return { controls, tabs };
}
