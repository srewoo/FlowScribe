/**
 * recorder.js: owns recording sessions. A session starts in one tab and also
 * covers tabs opened from it. State is saved after every change because Chrome
 * may stop this worker at any time.
 */
import { NetworkRecorder } from '../network/network-recorder.js';
import * as SessionActions from '../utils/session-actions.js';
import Logger from '../utils/logger.js';

const HISTORY_LIMIT = 50;
const SAME_PRESS_MS = 80; // nobody clicks twice this fast; one press was reported twice
const isWebPage = (url) => /^https?:/.test(url || '');
const withoutHash = (url) => String(url).split('#')[0];

export class Recorder {
  constructor(getSettings) {
    this.getSettings = getSettings;
    this.sessions = new Map();
    this.activeSessionsByTab = new Map();
    this.currentSessionId = null;
    this.network = new NetworkRecorder(request => this.addRequest(request));
  }

  get storage() { return chrome.storage.session || chrome.storage.local; }

  async restore() {
    const { flowScribeActiveSessions: saved } = await this.storage.get(['flowScribeActiveSessions']);
    if (!saved || this.sessions.size > 0) return;
    this.sessions = new Map(saved.sessions);
    this.activeSessionsByTab = new Map(saved.activeSessionsByTab);
    this.currentSessionId = saved.currentSessionId;
    if (this.current?.status === 'recording' && this.getSettings().enableNetworkRecording) this.network.start();
  }

  async persist() {
    try {
      await this.storage.set({
        flowScribeActiveSessions: {
          sessions: [...this.sessions], activeSessionsByTab: [...this.activeSessionsByTab], currentSessionId: this.currentSessionId
        }
      });
    } catch (error) {
      Logger.error('Could not save the recording:', error);
    }
  }

  get current() { return this.sessions.get(this.currentSessionId) || null; }

  sessionForTab(tabId) {
    const session = this.sessions.get(this.activeSessionsByTab.get(tabId));
    return session && session.status !== 'completed' ? session : null;
  }

  tabsOf(session) {
    return [...this.activeSessionsByTab].filter(([, id]) => id === session.id).map(([tabId]) => tabId);
  }

  /** Tell every page of the session; pages that are closed or loading are fine to miss. */
  broadcast(session, message) {
    return Promise.all(this.tabsOf(session).map(tabId => chrome.tabs.sendMessage(tabId, message).catch(() => {})));
  }

  // ----- Commands -----

  async start(tabId) {
    const running = this.current;
    if (running && ['recording', 'paused'].includes(running.status)) {
      if (running.tabId === tabId) return running.id;
      throw new Error('Another tab is being recorded. Stop that recording first.');
    }
    const tab = await chrome.tabs.get(tabId);
    if (!isWebPage(tab.url)) throw new Error('This page cannot be recorded. Open a normal web page first.');

    const session = {
      id: `session_${crypto.randomUUID()}`, tabId, url: tab.url, title: tab.title, startTime: Date.now(), endTime: null,
      status: 'recording', networkRequests: [],
      actions: [{ id: crypto.randomUUID(), type: 'navigation', url: tab.url, tabId, timestamp: Date.now() }]
    };
    this.sessions = new Map([[session.id, session]]); // finished sessions live in history
    this.activeSessionsByTab = new Map([[tabId, session.id]]);
    this.currentSessionId = session.id;
    try {
      await this.sendStart(tabId);
    } catch (error) {
      Logger.error('Could not reach the page:', error);
      this.sessions.clear();
      this.activeSessionsByTab.clear();
      this.currentSessionId = null;
      throw new Error('Could not reach the page. Refresh it and try again.');
    }
    if (this.getSettings().enableNetworkRecording) this.network.start();
    await this.persist();
    return session.id;
  }

  async sendStart(tabId) {
    await this.hookDialogs(tabId);
    try {
      await chrome.tabs.sendMessage(tabId, { type: 'START_RECORDING' });
    } catch {
      // The tab was open before the extension was installed.
      await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ['content.js'] });
      await chrome.tabs.sendMessage(tabId, { type: 'START_RECORDING' });
    }
  }

  async hookDialogs(tabId) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId, allFrames: true }, files: ['dialog-hook.js'], world: 'MAIN', injectImmediately: true
      });
    } catch (error) {
      Logger.warn('Dialogs will not be recorded on this page:', error?.message);
    }
  }

  async pause() {
    const session = this.requireCurrent();
    session.status = 'paused';
    session.pausedTime = Date.now();
    await this.broadcast(session, { type: 'PAUSE_RECORDING' });
    await this.persist();
  }

  async resume() {
    const session = this.requireCurrent();
    session.status = 'recording';
    await this.broadcast(session, { type: 'RESUME_RECORDING' });
    await this.persist();
  }

  async stop() {
    const session = this.requireCurrent();
    this.network.stop();
    session.status = 'completed';
    session.endTime = Date.now();
    await this.broadcast(session, { type: 'STOP_RECORDING' });
    this.activeSessionsByTab.clear();
    this.currentSessionId = null;
    await this.addToHistory(session);
    await this.persist();
    return session;
  }

  requireCurrent() {
    if (!this.current) throw new Error('No recording is in progress.');
    return this.current;
  }

  async addToHistory({ id, url, title, startTime, endTime, actions, networkRequests }) {
    const { recordingHistory = [] } = await chrome.storage.local.get(['recordingHistory']);
    const entry = { id, url, title, startTime, endTime, timestamp: startTime, actionCount: actions.length, actions, networkRequests };
    await chrome.storage.local.set({ recordingHistory: [entry, ...recordingHistory].slice(0, HISTORY_LIMIT) });
  }

  // ----- Events from pages and tabs -----

  addAction(action, sender, isUpdate) {
    const session = this.sessionForTab(sender.tab?.id);
    if (session?.status !== 'recording') return;
    if (action.type === 'file-chooser') {
      const last = session.actions[session.actions.length - 1];
      if (last?.type === 'click') last.openedFileChooser = true;
      return;
    }
    // Inside a frame, the step still belongs to the page that contains it.
    const stored = { ...action, tabId: sender.tab.id, url: sender.frameId ? sender.tab.url : action.url };
    if (!isUpdate && this.isSamePress(session, stored)) return;
    const last = session.actions[session.actions.length - 1];
    if (stored.viaHistory && last?.type === 'navigation' && last.tabId === stored.tabId && last.url === stored.url) {
      last.viaHistory = true; // the tab reported the page before the page reported the button
      this.persist();
      return;
    }
    if (isUpdate) SessionActions.updateAction(this, stored, sender.tab.id);
    else SessionActions.appendAction(this, stored, sender.tab.id);
    this.persist();
    chrome.tabs.sendMessage(session.tabId, { type: 'ACTION_COUNT', count: session.actions.length }, { frameId: 0 }).catch(() => {});
  }

  isSamePress(session, action) {
    const last = session.actions[session.actions.length - 1];
    return action.type === 'click' && last?.type === 'click' && last.tabId === action.tabId
      && Math.abs(action.timestamp - last.timestamp) < SAME_PRESS_MS
      && JSON.stringify([last.frame, last.target]) === JSON.stringify([action.frame, action.target]);
  }

  addRequest(request) {
    const session = this.sessionForTab(request.tabId);
    if (session?.status !== 'recording') return;
    session.networkRequests.push(request);
    this.persist();
  }

  onTabCreated(tab) {
    const session = this.sessionForTab(tab.openerTabId);
    if (session?.status === 'recording') this.activeSessionsByTab.set(tab.id, session.id);
  }

  onTabUpdated(tabId, change, tab) {
    const session = this.sessionForTab(tabId);
    if (session?.status !== 'recording') return;
    if (change.status === 'loading') this.hookDialogs(tabId);
    if (isWebPage(change.url)) {
      const previous = session.actions.filter(action => action.tabId === tabId).pop();
      const lastUrl = session.actions.filter(a => a.tabId === tabId && a.type === 'navigation').pop()?.url;
      if (!previous || withoutHash(lastUrl) !== withoutHash(change.url)) {
        session.actions.push({ id: crypto.randomUUID(), type: 'navigation', url: change.url, title: tab.title || '', tabId, timestamp: Date.now() });
        this.persist();
      }
    }
    if (change.status === 'complete' && this.getSettings().includeScreenshots) this.addScreenshot(session, tab);
  }

  async onTabRemoved(tabId) {
    const session = this.sessionForTab(tabId);
    if (!session) return;
    this.activeSessionsByTab.delete(tabId);
    if (session.tabId === tabId) await this.stop();
  }

  /** One small image per page, for AI generation. */
  async addScreenshot(session, tab) {
    session.screenshots ??= [];
    if (!tab.active || session.screenshots.length >= 12 || session.screenshots.some(shot => shot.url === tab.url)) return;
    try {
      const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 55 });
      session.screenshots.push({ url: tab.url, dataUrl });
      this.persist();
    } catch (error) {
      Logger.warn('Screenshot failed:', error?.message);
    }
  }
}
