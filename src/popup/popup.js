/**
 * popup.js: the panel. Holds the open recording and connects the views.
 */
import { ActionList } from './action-list.js';
import { formatUrl } from './action-text.js';
import { AssertionView } from './assertion-view.js';
import { activeTab, byId, request, setBusy } from './dom.js';
import { showToast } from './feedback.js';
import { FrameworkPicker } from './framework-picker.js';
import { HistoryView } from './history-view.js';
import { ReplayView } from './replay-view.js';
import { ScriptView } from './script-view.js';
import { SettingsView } from './settings-view.js';
import { applyNewerValues, formatDuration, getElapsed, getRecorderView, getSessionFlags, pluralize } from './ui-logic.js';

const LIVE_REFRESH_MS = 1000;

class Panel {
  constructor() {
    this.isInPage = window.parent !== window;
    this.isRecording = false;
    this.isPaused = false;
    this.session = null;
    this.actions = [];
    this.tabs = [...document.querySelectorAll('.tab-btn')];
    this.controls = byId('recorderControls');
    this.buttons = {
      start: byId('startRecordingBtn'), stop: byId('stopRecordingBtn'), pause: byId('pauseRecordingBtn'),
      resume: byId('pauseRecordingBtn'), generate: byId('generateScriptBtn')
    };
    this.settings = new SettingsView(() => this.framework.show());
    this.framework = new FrameworkPicker(this.settings);
    this.assertions = new AssertionView(() => this.switchTab('assertions'));
    this.history = new HistoryView(session => this.openSession(session));
    this.list = new ActionList(this);
    this.replay = new ReplayView(this, this.list);
    this.script = new ScriptView();
    this.bindEvents();
    this.load();
  }

  get sessionId() { return this.session?.id; }
  get networkRequests() { return this.session?.networkRequests || []; }

  bindEvents() {
    if (this.isInPage) {
      document.body.classList.add('panel-mode');
      document.querySelector('.header h1').classList.add('visually-hidden');
    }
    this.tabs.forEach(tab => {
      tab.addEventListener('click', () => this.switchTab(tab.dataset.tab));
      tab.addEventListener('keydown', event => this.onTabKey(event));
    });
    this.buttons.start.addEventListener('click', () => this.start());
    this.buttons.stop.addEventListener('click', () => this.stop());
    this.buttons.pause.addEventListener('click', () => this.pauseOrResume());
    this.buttons.generate.addEventListener('click', () => this.generate());
    byId('addAssertionBtn').addEventListener('click', () => { this.switchTab('assertions'); this.assertions.startPicker(); });
    byId('historyRecordBtn').addEventListener('click', () => this.switchTab('record', { focus: true }));
    byId('dockInPageBtn').addEventListener('click', () => this.dockInPage());
    Object.entries({ helpLink: 'help.html', privacyLink: 'privacy.html' }).forEach(([id, page]) => {
      byId(id).addEventListener('click', event => { event.preventDefault(); chrome.tabs.create({ url: chrome.runtime.getURL(page) }); });
    });
  }

  async load() {
    const loaders = [this.settings.load(), this.loadSession(), this.history.load(), this.assertions.load()];
    const failure = (await Promise.allSettled(loaders)).find(({ status }) => status === 'rejected');
    if (failure) {
      console.error('[FlowScribe]', failure.reason);
      showToast('Some saved data could not be loaded. Close and reopen the panel.', 'error');
    }
    this.update();
  }

  async loadSession() {
    const { session } = await request('GET_CURRENT_SESSION');
    if (!session) return;
    this.session = session;
    this.actions = session.actions;
    Object.assign(this, getSessionFlags(session.status));
    if (this.isRecording) this.startTimer();
  }

  // ----- Tabs -----

  switchTab(name, { focus = false } = {}) {
    this.tabs.forEach(tab => {
      const isActive = tab.dataset.tab === name;
      tab.classList.toggle('active', isActive);
      tab.setAttribute('aria-selected', String(isActive));
      tab.tabIndex = isActive ? 0 : -1;
      if (isActive && focus) tab.focus();
    });
    document.querySelectorAll('.tab-content').forEach(content => { content.hidden = content.id !== `tab-${name}`; });
  }

  onTabKey(event) {
    const current = this.tabs.indexOf(event.currentTarget);
    const { length } = this.tabs;
    const target = { ArrowRight: (current + 1) % length, ArrowLeft: (current - 1 + length) % length, Home: 0, End: length - 1 }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    this.switchTab(this.tabs[target].dataset.tab, { focus: true });
  }

  // ----- Display -----

  get view() {
    return getRecorderView({ isRecording: this.isRecording, isPaused: this.isPaused, actionCount: this.actions.length });
  }

  update() {
    this.assertions.showFor(this.sessionId);
    const { state, label } = this.view;
    byId('statusDot').hidden = state !== 'recording'; // marks one real state: recording right now
    const status = byId('statusText');
    if (status.textContent !== label) status.textContent = label;
    byId('actionCount').textContent = pluralize(this.actions.length, 'step');
    byId('duration').textContent = formatDuration(getElapsed(this.session));
    const url = byId('sessionUrl');
    url.hidden = !this.session?.url;
    url.textContent = this.session?.url ? formatUrl(this.session.url) : '';
    url.title = this.session?.url || '';
    byId('addAssertionBtn').hidden = !this.isRecording;
    byId('replayBtn').hidden = this.isRecording || this.actions.length === 0;
    this.updateButtons();
    this.list.render();
  }

  /** Show only the buttons that apply now, with the main one first. */
  updateButtons() {
    const { state, buttons } = this.view;
    if (this.controls.dataset.state === state) return;
    this.controls.dataset.state = state;
    const hadFocus = this.controls.contains(document.activeElement);
    Object.values(this.buttons).forEach(button => { button.hidden = true; });
    buttons.forEach((name, index) => {
      const button = this.buttons[name];
      button.hidden = false;
      button.classList.toggle('btn-primary', index === 0 && name !== 'stop');
      button.classList.toggle('btn-danger', index === 0 && name === 'stop');
      this.controls.append(button);
    });
    const { pause, start } = this.buttons;
    pause.querySelector('.btn-label').textContent = state === 'paused' ? 'Resume' : 'Pause';
    pause.querySelector('use').setAttribute('href', state === 'paused' ? '#i-play' : '#i-pause');
    start.querySelector('.btn-label').textContent = state === 'complete' ? 'Record again' : 'Start recording';
    if (hadFocus) this.buttons[buttons[0]].focus();
  }

  // ----- Live updates while recording -----

  startTimer() {
    clearInterval(this.timer);
    this.timer = setInterval(() => {
      if (!this.isRecording || this.isPaused) return;
      byId('duration').textContent = formatDuration(getElapsed(this.session));
      this.refresh();
    }, LIVE_REFRESH_MS);
  }

  /** Pull in what was just recorded. Known steps keep their ids and on/off state. */
  async refresh() {
    const known = this.actions;
    const knownCount = known.length;
    const { session } = await request('GET_CURRENT_SESSION').catch(() => ({}));
    if (!this.isRecording) return;
    if (session === null) { this.onRecordingEnded(); return; }
    // The list was edited while the request was in flight; the next tick catches up.
    if (session?.id !== this.sessionId || this.actions !== known || known.length !== knownCount) return;
    const added = session.actions.slice(knownCount);
    const changed = applyNewerValues(known, session.actions);
    if (added.length === 0 && !changed) return;
    known.push(...added);
    this.update();
  }

  /** The recorded tab was closed, so the recording was saved without the Stop button. */
  async onRecordingEnded() {
    clearInterval(this.timer);
    await this.history.load();
    const saved = this.history.sessions.find(({ id }) => id === this.sessionId);
    this.finish(saved || { ...this.session, status: 'completed', endTime: Date.now() });
    showToast('The recorded tab was closed. The recording is saved.', 'info');
  }

  async syncBeforeEdit() { if (this.isRecording) await this.refresh(); }

  commitActions(actions) {
    this.actions = actions;
    this.replay.hideResults();
    const saved = this.isRecording ? request('UPDATE_ACTIONS', { actions }) : this.history.updateActions(this.sessionId, actions);
    saved.catch(error => showToast(`Could not save the change. ${error.message}`, 'error'));
    this.update();
  }

  /** Empties the panel. A finished recording stays in history. */
  clearActions() {
    if (this.isRecording) { this.commitActions([]); return; }
    Object.assign(this, { session: null, actions: [] });
    this.replay.hideResults();
    this.update();
  }

  // ----- Commands -----

  async start() {
    setBusy(this.buttons.start, true);
    try {
      const tab = await activeTab();
      const { sessionId } = await request('START_RECORDING_SESSION', { tabId: tab.id });
      this.session = { id: sessionId, status: 'recording', url: tab.url, title: tab.title, startTime: Date.now() };
      Object.assign(this, { isRecording: true, isPaused: false, actions: [] });
      this.assertions.adoptFor(sessionId);
      this.list.reset();
      this.replay.hideResults();
      this.update();
      this.startTimer();
      showToast('Recording. Use the page as you normally would.', 'success');
      // Step aside, so the page and its recording badge are visible.
      if (this.isInPage) window.parent.postMessage({ type: 'flowscribe-minimize' }, '*'); else window.close();
    } catch (error) {
      showToast(`Could not start recording. ${error.message}`, 'error');
    } finally {
      setBusy(this.buttons.start, false);
    }
  }

  async pauseOrResume() {
    try {
      await request(this.isPaused ? 'RESUME_RECORDING' : 'PAUSE_RECORDING');
      this.isPaused = !this.isPaused;
      Object.assign(this.session, this.isPaused ? { status: 'paused', pausedTime: Date.now() } : { status: 'recording' });
      this.update();
      showToast(`Recording ${this.isPaused ? 'paused' : 'resumed'}`, 'info');
    } catch (error) {
      showToast(error.message, 'error');
    }
  }

  async stop() {
    setBusy(this.buttons.stop, true);
    try {
      const { session } = await request('STOP_RECORDING_SESSION');
      this.finish(session);
      await this.history.load();
      showToast(`Recording saved with ${pluralize(this.actions.length, 'step')}`, 'success');
    } catch (error) {
      showToast(`Could not stop recording. ${error.message}`, 'error');
    } finally {
      setBusy(this.buttons.stop, false);
    }
  }

  finish(session) {
    clearInterval(this.timer);
    Object.assign(this, { session, isRecording: false, isPaused: false, actions: [...session.actions || []] });
    this.update();
  }

  openSession(session) {
    if (!session) return;
    if (this.isRecording) { showToast('Stop the current recording before opening another one.', 'error'); return; }
    this.list.reset();
    this.replay.hideResults();
    this.finish(session);
    this.switchTab('record', { focus: true });
    showToast(`Opened recording with ${pluralize(this.actions.length, 'step')}`, 'success');
  }

  generate() {
    const actions = this.list.enabled;
    if (actions.length === 0) { showToast('No steps are selected. Turn on at least one step or type.', 'error'); return undefined; }
    const { selectedFramework } = this.settings.values;
    return this.script.generate({
      framework: selectedFramework,
      language: this.framework.language,
      actions,
      networkRequests: this.settings.values.enableNetworkRecording ? this.networkRequests : [],
      assertions: this.assertions.items,
      sessionId: this.sessionId,
      title: this.session?.title
    }, this.settings.values);
  }

  async dockInPage() {
    try {
      await chrome.tabs.sendMessage((await activeTab()).id, { type: 'TOGGLE_PANEL' }, { frameId: 0 });
      showToast('Opened the floating panel in the page', 'success');
    } catch {
      showToast('The floating panel cannot open on this page. Try a normal web page.', 'error');
    }
  }
}

document.addEventListener('DOMContentLoaded', () => { new Panel(); });
