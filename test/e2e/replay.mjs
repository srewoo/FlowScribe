/**
 * replay.mjs: replays the two-tab flow with Chrome's own pop-up blocking on.
 *
 *   npm run build && node test/e2e/replay.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startApp } from './app.mjs';
import { openBrowser, recordFlows } from './record.mjs';

const upload = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'flowscribe-replay-')), 'report.txt');
fs.writeFileSync(upload, 'x');
const { server, url } = await startApp();
const context = await openBrowser({ ignoreDefaultArgs: ['--disable-popup-blocking'] });
try {
  const { tabs } = await recordFlows(context, url, upload);
  const page = await context.browser.newPage({ type: 'window' });
  await page.goto(url);
  const tabId = await context.tabIdOf(url);
  const result = await context.panel.evaluate((request) => new Promise(resolve => {
    let reason = '';
    chrome.runtime.onMessage.addListener(message => {
      if (message.reason) reason = `${message.title}: ${message.reason}`;
      if (message.type === 'REPLAY_DONE') resolve({ ...message, reason });
    });
    chrome.runtime.sendMessage(request);
  }), { type: 'START_REPLAY', ...tabs, tabId, secrets: { TEST_PASSWORD: 's3cret!"\'' } });
  assert.equal(result.failed, 0, result.reason);
  assert.equal(result.passed, result.total);
  console.log(`ok   ${result.total} steps across two tabs replayed`);
} catch (error) {
  console.error('BAD ', error.message);
  process.exitCode = 1;
} finally {
  await context.browser.close();
  server.closeAllConnections();
  server.close();
}
