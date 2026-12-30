/**
 * panel-host.js: opens the panel from the toolbar icon, only for the tab where
 * it was asked for.
 */
import Logger from '../utils/logger.js';

const PANEL = 'popup.html';
const openIn = new Set();

export async function toggleInPagePanel(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { type: 'TOGGLE_PANEL' }, { frameId: 0 });
  } catch {
    try {
      // The tab was open before the extension was installed.
      await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
      await chrome.tabs.sendMessage(tabId, { type: 'TOGGLE_PANEL' }, { frameId: 0 });
    } catch (error) {
      Logger.error('The panel cannot open on this page:', error.message);
    }
  }
}

export function setupPanelHost() {
  chrome.action.onClicked.addListener((tab) => {
    if (!tab?.id) return;
    if (!chrome.sidePanel?.open) { toggleInPagePanel(tab.id); return; }
    // open() must run before anything is awaited, or Chrome no longer sees a user click.
    chrome.sidePanel.open({ tabId: tab.id })
      .then(() => {
        openIn.add(tab.id);
        return chrome.sidePanel.setOptions({ tabId: tab.id, path: PANEL, enabled: true });
      })
      .catch((error) => {
        Logger.warn('Side panel did not open, using the in-page panel:', error?.message);
        toggleInPagePanel(tab.id);
      });
  });

  chrome.tabs.onActivated.addListener(({ tabId }) => {
    if (!chrome.sidePanel?.setOptions) return;
    chrome.sidePanel.setOptions(openIn.has(tabId) ? { tabId, path: PANEL, enabled: true } : { tabId, enabled: false }).catch(() => {});
  });
  chrome.tabs.onRemoved.addListener((tabId) => openIn.delete(tabId));
}
