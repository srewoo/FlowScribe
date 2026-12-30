/**
 * panel.mjs: uses the panel itself, docked in a real page: record, edit, replay
 * on a working and a broken site, generate and download.
 *
 *   npm run build && node test/e2e/panel.mjs [folder for screenshots]
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { startApp } from './app.mjs';
import { openBrowser, signIn, useEveryControl } from './record.mjs';

const shots = process.argv[2];
const upload = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'flowscribe-panel-')), 'report.txt');
fs.writeFileSync(upload, 'x');
let broken = '';
const { server, url } = await startApp(() => broken);
const { browser, send, panel, tabIdOf } = await openBrowser();
const step = (text) => console.log(`ok   ${text}`);

/** The docked panel is an extension page inside the site. */
async function openPanel(page) {
  const tabId = await tabIdOf(url);
  await page.bringToFront();
  await panel.evaluate(id => chrome.tabs.sendMessage(id, { type: 'TOGGLE_PANEL' }, { frameId: 0 }), tabId);
  const target = await page.waitForFrame(frame => frame.url().endsWith('/popup.html'));
  await target.waitForSelector('#language option');
  return target;
}

const textOf = (frame, selector) => frame.$eval(selector, element => element.textContent.trim());
const click = (frame, selector) => frame.$eval(selector, element => element.click());
const waitForText = (frame, selector, pattern) => frame.waitForFunction(
  (css, source) => new RegExp(source).test(document.querySelector(css)?.textContent), { timeout: 60000, polling: 200 }, selector, pattern
);

async function replay(page, frame) {
  await page.bringToFront();
  await click(frame, '#replayBtn');
  if (await frame.$eval('#secretsModal', dialog => dialog.open)) {
    await frame.$eval('#secretsFields input', input => { input.value = 's3cret!"\''; });
    await click(frame, '#secretsForm [type=submit]');
  }
}

try {
  const page = await browser.newPage({ type: 'window' }); // both windows stay visible, as Chrome pauses hidden tabs
  await page.goto(url);
  let frame = await openPanel(page);
  // Left over from an earlier recording: it must not reach this script.
  await panel.evaluate(() => chrome.storage.local.set({ assertions: [{ id: 1, selectorType: 'css', selector: '#old-check', type: 'visible' }, { id: 2, sessionId: 'session_old', selectorType: 'css', selector: '#old-check', type: 'visible' }] }));
  await click(frame, '#startRecordingBtn');
  await waitForText(frame, '#statusText', '^Recording$');
  await signIn(page);
  await page.waitForFunction(() => /^[1-9]\d* /.test(document.querySelector('.flowscribe-action-count')?.textContent), { timeout: 5000 });
  const siteTab = await tabIdOf(url);
  const stepCount = async () => (await send({ type: 'GET_CURRENT_SESSION' })).session.actions.length;
  const before = await stepCount();
  await panel.evaluate(id => chrome.tabs.sendMessage(id, { type: 'START_ELEMENT_PICKER' }), siteTab);
  await page.hover('tr:nth-child(2) button');
  await page.click('tr:nth-child(2) button');
  const { pickedElement } = await (await panel.waitForFunction(async () => {
    const saved = await chrome.storage.local.get('pickedElement');
    return saved.pickedElement && saved;
  }, { timeout: 5000, polling: 200 })).jsonValue();
  assert.equal(await page.$$eval(pickedElement.cssSelector, found => found.map(el => el.closest('tr').textContent).join()), 'BetaEdit');
  assert.equal(await stepCount(), before, 'picking an element was recorded as a step');
  step(`picks an element without recording it: ${pickedElement.cssSelector}`);
  assert.equal(await useEveryControl(page, upload), 'Everything saved');
  await send({ type: 'STOP_RECORDING_SESSION' });
  step('recorded from the docked panel');

  await page.bringToFront();
  frame = page.frames().find(item => item.url().endsWith('/popup.html')) || await openPanel(page);
  await click(frame, '.history-open');
  await replay(page, frame);
  await waitForText(frame, '#replayStatus', '^Replay (passed|failed)');
  assert.ok(await frame.$$eval('.action-result.is-passed', list => list.length) > 20, await textOf(frame, '#replayStatus'));
  step('the docked panel replays in a new tab and keeps its results');

  await panel.reload();
  await panel.waitForSelector('.history-open');
  const tabId = await tabIdOf(url);
  await panel.evaluate(id => { const query = chrome.tabs.query.bind(chrome.tabs); chrome.tabs.query = async (q) => (q.active ? [await chrome.tabs.get(id)] : query(q)); }, tabId);
  frame = panel;
  await click(frame, '.history-open');
  await waitForText(frame, '#statusText', 'complete');
  const count = Number(await textOf(frame, '#actionListCount'));
  assert.ok(count > 25, `only ${count} steps`);
  step(`history reopens the recording (${count} steps)`);
  if (shots) await panel.screenshot({ path: `${shots}/panel-steps.png` });

  await click(frame, '#addStepBtn');
  await frame.$eval('#saveStepBtn', button => button.click());
  await waitForText(frame, '#stepValueError', 'Enter the text');
  await frame.$eval('#stepValue', input => { input.value = 'Everything saved'; });
  await click(frame, '#saveStepBtn');
  await waitForText(frame, '#actionsList', 'Text "Everything saved" is shown');
  step('added a text check, with an error for an empty one');

  const search = await frame.$$eval('#actionsList li[data-id]', rows => rows.find(row => /Press Enter/.test(row.textContent)).dataset.id);
  await click(frame, `[data-id="${search}"] .edit-action`);
  if (shots) await panel.screenshot({ path: `${shots}/panel-edit.png` });
  const options = await frame.$$eval('#stepLocator option', list => list.map(option => option.textContent));
  assert.ok(options.length > 1, 'no choice of locators');
  await frame.$eval('#stepLocator', select => { select.value = '1'; });
  await click(frame, '#saveStepBtn');
  step(`edited a step; it offers ${options.length} verified locators`);

  await replay(page, frame);
  await waitForText(frame, '#replayStatus', '^Replay (passed|failed)');
  if (shots) await panel.screenshot({ path: `${shots}/panel-replay.png` });
  const status = await textOf(frame, '#replayStatus');
  const reason = await frame.$$eval('.action-reason:not([hidden])', list => list.map(item => `${item.closest('li').textContent}`.replace(/\s+/g, ' ')).join());
  console.log(`     ${status} ${reason}`);
  // The upload cannot be replayed, so the server refuses the last request: that is reported, not hidden.
  assert.match(reason, /The server answered 422; the recording had 200/);
  step('replay runs every step and reports the skipped upload\'s effect');

  broken = 'login';
  await replay(page, frame);
  await waitForText(frame, '#replayStatus', '^Replay failed');
  assert.match(await frame.$$eval('.action-reason:not([hidden])', list => list[0].textContent), /hidden or disabled/);
  if (shots) await panel.screenshot({ path: `${shots}/panel-replay-failed.png` });
  step('replay on a broken site fails at the broken step');

  await click(frame, 'input[value=selenium]');
  await frame.waitForSelector('#language option[value=java]');
  await frame.select('#language', 'java');
  await frame.evaluate(() => {
    window.zips = [];
    const create = URL.createObjectURL;
    URL.createObjectURL = (blob) => { window.zips.push(blob); return create(blob); };
  });
  await new Promise(resolve => setTimeout(resolve, 300));
  await click(frame, '#generateScriptBtn');
  await frame.waitForSelector('#scriptModal[open]');
  assert.match(await textOf(frame, '#scriptContent'), /class \w+Test/);
  assert.match(await textOf(frame, '#scriptNotes'), /TEST_PASSWORD/);
  assert.doesNotMatch(await textOf(frame, '#scriptContent'), /old-check/);
  if (shots) await panel.screenshot({ path: `${shots}/panel-script.png` });
  await click(frame, '#downloadProjectBtn');
  const bytes = await frame.evaluate(async () => Array.from(new Uint8Array(await window.zips[0].arrayBuffer())));
  const files = Object.keys(unzipSync(Uint8Array.from(bytes)));
  assert.ok(files.includes('recorded-test/pom.xml') && files.includes('recorded-test/README.md'), files.join());
  step(`language choice and project download work (${files.length} files)`);
} catch (error) {
  console.error('BAD ', error);
  if (shots) await panel.screenshot({ path: `${shots}/panel-error.png` });
  process.exitCode = 1;
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
}
