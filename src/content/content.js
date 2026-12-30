/**
 * content.js: the recorder's entry point in every page and frame. It listens
 * for commands and connects the recorder, overlays, picker and replay.
 */
import { ActionCapture } from './capture.js';
import { ElementPicker } from './element-picker.js';
import { getOrCreatePanel } from './floating-panel.js';
import { answerFramePathRequests, getFramePath } from './frame-path.js';
import { RecordingIndicator } from './recording-indicator.js';
import { performStep } from './replay.js';

const isTop = window.top === window;
const KEEP_AWAKE_MS = 20000; // Chrome stops the background worker after 30 idle seconds, which would lose requests and clicks

class FlowScribeRecorder {
  constructor() {
    this.isRecording = false;
    this.indicator = null;
    this.picker = new ElementPicker();
    this.capture = new ActionCapture((action, isUpdate) => this.send(action, isUpdate), () => Boolean(this.picker.isPickerActive));
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => this.onMessage(message, sendResponse));
    answerFramePathRequests();
    if (isTop) window.navigation?.addEventListener('navigate', event => this.onNavigate(event));
    this.resumeAfterNavigation();
  }

  send(action, isUpdate) {
    chrome.runtime.sendMessage({ type: isUpdate ? 'ACTION_UPDATED' : 'ACTION_RECORDED', action }).catch(() => {
      this.stop(); // the extension was reloaded or removed
    });
  }

  /** Back and Forward in the browser are steps of their own; an app's own back button is a click. */
  onNavigate({ navigationType, userInitiated, destination }) {
    if (!this.isRecording || navigationType !== 'traverse' || !userInitiated) return;
    this.capture.record('navigation', null, { url: destination.url, viaHistory: true });
  }

  onMessage(message, sendResponse) {
    const commands = {
      START_RECORDING: () => this.start(),
      STOP_RECORDING: () => this.stop(),
      PAUSE_RECORDING: () => this.pause(),
      RESUME_RECORDING: () => this.start(),
      START_ELEMENT_PICKER: () => isTop && this.picker.startElementPicker(),
      STOP_ELEMENT_PICKER: () => this.picker.stopElementPicker(),
      ACTION_COUNT: () => this.indicator?.updateActionCount(message.count),
      TOGGLE_PANEL: () => isTop && getOrCreatePanel().toggle()
    };
    if (message.type === 'REPLAY_STEP') return this.replay(message.step, sendResponse);
    if (!commands[message.type]) return false;
    commands[message.type]();
    if (isTop) sendResponse({ success: true });
    return false;
  }

  /** Every frame receives the step; only the one it was recorded in performs it. */
  replay(step, sendResponse) {
    getFramePath()
      .then(async (path) => {
        if (JSON.stringify(path) !== JSON.stringify(step.target?.frame || [])) return;
        sendResponse(await performStep(step).catch(error => ({ status: 'failed', reason: error.message })));
      });
    return true;
  }

  /** The page asks on load, so a recording continues across navigations. */
  async resumeAfterNavigation(retries = 3) {
    try {
      const response = await chrome.runtime.sendMessage({ type: 'CHECK_RECORDING_STATE' });
      if (!response?.isRecording) return;
      this.actionCount = response.actionCount;
      this.start();
    } catch {
      if (retries > 0) setTimeout(() => this.resumeAfterNavigation(retries - 1), 300);
    }
  }

  start() {
    if (this.isRecording) return;
    this.isRecording = true;
    this.capture.start();
    if (!isTop) return;
    this.keepAwake = setInterval(() => this.ping(), KEEP_AWAKE_MS);
    if (this.indicator) this.indicator.setPaused(false);
    else if (document.body) this.showIndicator();
    else document.addEventListener('DOMContentLoaded', () => this.showIndicator(), { once: true });
  }

  async ping() {
    try {
      await chrome.runtime.sendMessage({ type: 'CHECK_RECORDING_STATE' });
    } catch {
      this.stop(); // the extension was reloaded or removed
    }
  }

  pause() {
    if (!this.isRecording) return;
    this.isRecording = false;
    clearInterval(this.keepAwake);
    this.capture.stop();
    this.indicator?.setPaused(true);
  }

  stop() {
    if (this.isRecording) this.capture.stop();
    clearInterval(this.keepAwake);
    this.isRecording = false;
    this.indicator?.remove();
    this.indicator = null;
  }

  showIndicator() {
    if (!this.isRecording || this.indicator) return;
    this.indicator = new RecordingIndicator();
    this.indicator.create();
    if (this.actionCount) this.indicator.updateActionCount(this.actionCount);
  }
}

// Injecting the script twice must not create a second recorder.
if (!window.flowScribeRecorder) window.flowScribeRecorder = new FlowScribeRecorder();
