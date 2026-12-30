/**
 * replay-runner.js: performs the steps in the open browser and reports each
 * result, so a broken locator shows up before the script leaves the panel.
 */
import { NetworkRecorder } from '../network/network-recorder.js';

const TIMEOUT_MS = 10000;
const REPLY_MS = 12000;
const NAVIGATES = new Set(['click', 'dblclick', 'press', 'select', 'check']);
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const failed = (reason) => ({ status: 'failed', reason });

async function until(check, reason, timeout = TIMEOUT_MS) {
  const end = Date.now() + timeout;
  for (;;) {
    const result = await check();
    if (result) return result;
    if (Date.now() > end) throw new Error(reason);
    await sleep(100);
  }
}

export class ReplayRunner {
  /** @param {(progress: object) => void} report */
  constructor(report) {
    this.report = report;
    this.isRunning = false;
  }

  /** @param {{steps: object[], tabId: number, secrets: object}} request */
  async run({ steps, tabId, secrets = {} }) {
    if (this.isRunning) throw new Error('A replay is already running.');
    this.isRunning = true;
    this.tabs = [tabId];
    this.opened = [];
    this.requests = [];
    const network = new NetworkRecorder(request => this.requests.push(request));
    const onCreated = (tab) => { if (this.tabs.includes(tab.openerTabId)) this.opened.push(tab.id); };
    chrome.tabs.onCreated.addListener(onCreated);
    network.start();

    const summary = { passed: 0, failed: 0, skipped: 0 };
    try {
      for (let index = 0; index < steps.length && this.isRunning; index++) {
        const step = steps[index];
        this.report({ type: 'REPLAY_PROGRESS', index, total: steps.length, id: step.id, title: step.title, status: 'running' });
        const result = await this.perform(step, secrets).catch(error => failed(error.message));
        summary[result.status]++;
        this.report({ type: 'REPLAY_PROGRESS', index, total: steps.length, id: step.id, title: step.title, ...result });
        if (result.status === 'failed') break; // later steps depend on this one
      }
    } finally {
      const stopped = !this.isRunning;
      this.isRunning = false;
      network.stop();
      chrome.tabs.onCreated.removeListener(onCreated);
      this.report({ type: 'REPLAY_DONE', ...summary, total: steps.length, stopped });
    }
  }

  stop() { this.isRunning = false; }

  async perform(step, secrets) {
    const tabId = this.tabs[step.page];
    if (step.kind === 'goto') return this.goto(step, tabId);
    if (step.kind === 'expectUrl') return this.expectUrl(step, tabId);
    if (step.secret && !secrets[step.secret]) return failed(`Enter a value for ${step.secret} to replay this step.`);

    await this.whenLoaded(tabId);
    await this.setAnswers(tabId, step.dialogs || []);
    const startedAt = Date.now();
    const result = await this.send(tabId, step.secret ? { ...step, value: secrets[step.secret] } : step);
    if (result.status !== 'passed') return result;
    if (step.dialogs) await until(() => this.answersUsed(tabId), 'The recorded dialog did not appear.', 3000);
    if (step.response) await this.expectResponse(step.response, startedAt);
    if (step.opensPage) {
      this.tabs[step.opensPage] = await until(() => this.opened.shift(), 'No new tab opened. Chrome may have blocked a pop-up on this site.', 5000);
    }
    return result;
  }

  async goto(step, tabId) {
    if (step.isNewTab) this.tabs[step.page] = (await chrome.tabs.create({ url: step.url })).id;
    else {
      const { url } = await chrome.tabs.get(tabId);
      // Changing only the part after # would not reload the page.
      if (url === step.url || url.split('#')[0] === step.url.split('#')[0]) {
        await chrome.tabs.update(tabId, { url: step.url });
        await chrome.tabs.reload(tabId);
      } else await chrome.tabs.update(tabId, { url: step.url });
    }
    await sleep(200); // let the tab leave its previous "complete" state
    await this.whenLoaded(this.tabs[step.page]);
    return { status: 'passed' };
  }

  async expectUrl(step, tabId) {
    const pattern = new RegExp(step.pattern);
    let url = '';
    await until(async () => {
      ({ url = '' } = await chrome.tabs.get(tabId));
      return pattern.test(url);
    }, 'timeout').catch(() => { throw new Error(`Expected ${new URL(step.url).pathname}, but the page is ${url.split(/[?#]/)[0]}`); });
    await this.whenLoaded(tabId);
    return { status: 'passed' };
  }

  whenLoaded(tabId) {
    return until(async () => (await chrome.tabs.get(tabId)).status === 'complete', 'The page did not finish loading.', 30000);
  }

  async expectResponse({ method, status, pattern }, startedAt) {
    const matches = (request) => request.method === method && request.timestamp >= startedAt - 50 && new RegExp(pattern).test(request.url);
    const request = await until(() => this.requests.find(matches), `No ${method} request was sent, but the recording had one.`);
    if (request.statusCode !== status) throw new Error(`The server answered ${request.statusCode}; the recording had ${status}.`);
  }

  /** Dialog functions belong to the page, so the answers are set there. */
  async setAnswers(tabId, answers) {
    const target = { tabId, allFrames: true };
    await chrome.scripting.executeScript({ target, files: ['dialog-hook.js'], world: 'MAIN' });
    await chrome.scripting.executeScript({ target, world: 'MAIN', args: [answers], func: (list) => { window.__flowscribeAnswers = list; } });
  }

  async answersUsed(tabId) {
    const frames = await chrome.scripting.executeScript({
      target: { tabId, allFrames: true }, world: 'MAIN', func: () => (window.__flowscribeAnswers || []).length
    });
    return frames.some(({ result }) => result === 0);
  }

  async send(tabId, step) {
    const inFrame = step.target?.frame?.length > 0;
    const deadline = Date.now() + TIMEOUT_MS;
    for (;;) {
      try {
        const reply = await Promise.race([
          chrome.tabs.sendMessage(tabId, { type: 'REPLAY_STEP', step }, inFrame ? {} : { frameId: 0 }),
          sleep(REPLY_MS).then(() => failed('The page did not answer. The frame may be missing.'))
        ]);
        return reply || failed('The page did not answer.');
      } catch (error) {
        // The click worked and the page left before it could reply.
        if (/message (channel|port) closed|back\/forward cache/i.test(error.message) && NAVIGATES.has(step.kind)) return { status: 'passed' };
        if (!/Receiving end does not exist/i.test(error.message) || Date.now() > deadline) throw error;
        await sleep(200);
      }
    }
  }
}
