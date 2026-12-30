/**
 * background.js: connects the panel and the pages to the recorder, generator
 * and replay. Listeners are registered at once, because Chrome starts this
 * worker for an event and drops it if nothing is listening; `ready` makes the
 * handlers wait for saved state.
 */
import { buildSteps } from '../generators/index.js';
import * as SessionActions from '../utils/session-actions.js';
import Logger from '../utils/logger.js';
import { AIClient } from './ai-client.js';
import { generate } from './generate.js';
import { setupPanelHost } from './panel-host.js';
import { Recorder } from './recorder.js';
import { ReplayRunner } from './replay-runner.js';
import { SettingsStore } from './settings-store.js';

const settings = new SettingsStore();
const recorder = new Recorder(() => settings.values);
const replay = new ReplayRunner((progress) => { chrome.runtime.sendMessage(progress).catch(() => {}); });
let generation = null;

const ready = (async () => {
  await settings.load();
  await recorder.restore();
})().catch(error => Logger.error('Could not load saved state:', error));

/** Messages from recorded pages. A page is untrusted, so it can only add to its own recording. */
const PAGE_MESSAGES = {
  CHECK_RECORDING_STATE: (_, sender) => {
    const session = recorder.sessionForTab(sender.tab?.id);
    return { isRecording: session?.status === 'recording', actionCount: session?.actions.length };
  },
  ACTION_RECORDED: ({ action }, sender) => recorder.addAction(action, sender, false),
  ACTION_UPDATED: ({ action }, sender) => recorder.addAction(action, sender, true)
};

/** Messages from the panel. */
const PANEL_MESSAGES = {
  START_RECORDING_SESSION: async ({ tabId }) => {
    if (replay.isRunning) throw new Error('Wait for the replay to finish first.');
    return { sessionId: await recorder.start(tabId) };
  },
  STOP_RECORDING_SESSION: async () => ({ session: await recorder.stop() }),
  PAUSE_RECORDING: () => recorder.pause(),
  RESUME_RECORDING: () => recorder.resume(),
  GET_CURRENT_SESSION: () => ({ session: recorder.current }),
  UPDATE_ACTIONS: async ({ actions }) => {
    if (SessionActions.replaceActions(recorder, actions)) await recorder.persist();
  },
  GET_SETTINGS: () => ({ settings: settings.values }),
  UPDATE_SETTINGS: async ({ settings: changes }) => ({ settings: await settings.update(changes) }),
  LIST_MODELS: async ({ data }) => ({ models: await new AIClient(settings.values).listModels(data) }),
  GENERATE_SCRIPT: async (request) => {
    generation?.abort();
    const abort = generation = new AbortController();
    const session = recorder.sessions.get(request.sessionId);
    const images = settings.values.includeScreenshots ? (session?.screenshots || []).slice(0, 6).map(shot => shot.dataUrl) : [];
    return generate(request, settings.values, { abort, images });
  },
  CANCEL_GENERATION: () => generation?.abort(),
  START_REPLAY: ({ actions, networkRequests, tabId, secrets }) => {
    if (recorder.current) throw new Error('Stop the recording before replaying.');
    const { steps } = buildSteps(actions, { networkRequests });
    replay.run({ steps, tabId, secrets }).catch(error => Logger.error('Replay stopped:', error));
    return { stepCount: steps.length };
  },
  STOP_REPLAY: () => replay.stop()
};

const isFromPanel = (sender) => sender.id === chrome.runtime.id && (sender.url || '').startsWith(chrome.runtime.getURL(''));

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const handlers = isFromPanel(sender) ? PANEL_MESSAGES : PAGE_MESSAGES;
  if (!Object.hasOwn(handlers, message?.type)) return false; // meant for the panel, such as ELEMENT_PICKED
  ready
    .then(() => handlers[message.type](message, sender))
    .then(result => sendResponse({ success: true, ...result }))
    .catch(error => sendResponse({ success: false, error: error.message }));
  return true;
});

chrome.tabs.onCreated.addListener((tab) => ready.then(() => recorder.onTabCreated(tab)));
chrome.tabs.onUpdated.addListener((tabId, change, tab) => ready.then(() => recorder.onTabUpdated(tabId, change, tab)));
chrome.tabs.onRemoved.addListener((tabId) => ready.then(() => recorder.onTabRemoved(tabId)));
setupPanelHost();
