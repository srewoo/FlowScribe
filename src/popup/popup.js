import {
  getRecorderView, getSessionFlags, getElapsed, formatDuration, pluralize, validateAssertion, restoreAt, applyNewerValues
} from './ui-logic.js';
import { AISettingsForm } from './ai-settings.js';
import { getProviderName, isAIReady } from '../utils/ai-providers.js';
import { confirmDialog, showToast } from './feedback.js';

const HISTORY_PREVIEW_COUNT = 20;
const LIVE_REFRESH_MS = 1000;

// Debug mode - set to false for production
const DEBUG_MODE = false;
const Logger = {
  log: (...args) => DEBUG_MODE && console.log("[FlowScribe]", ...args),
  warn: (...args) => DEBUG_MODE && console.warn("[FlowScribe]", ...args),
  error: (...args) => console.error("[FlowScribe]", ...args),
  debug: (...args) => DEBUG_MODE && console.debug("[FlowScribe]", ...args)
};

// Escape recorded/page-derived strings before they touch innerHTML (XSS prevention).
function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function icon(name) {
  return `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
}

/**
 * FlowScribe Unified UI Controller v5.0
 * Complete implementation with tabs, assertions, history, and all UI features
 */
class FlowScribeUI {
  constructor() {
    this.isRecording = false;
    this.isPaused = false;
    this.currentSession = null;
    this.actions = [];
    this.assertions = [];
    this.selectedFramework = 'playwright';
    this.generatedScriptContent = null;
    this.settings = {};
    this.history = [];
    this.currentTab = 'record';
    this.isPickerActive = false;
    this.selectedAssertionType = 'visible';
    this.disabledActionIds = new Set();
    this.hiddenActionTypes = new Set();
    this._nextActionId = 1;

    this.durationTimer = null;
    this.showAllHistory = false;

    this.init();
  }

  async init() {
    this.isPanelMode = window.parent !== window;
    this.bindElements();
    this.setupEventListeners();
    this.setupPanelMode();
    await this.loadTheme();
    await this.loadSettings();
    await this.loadCurrentState();
    await this.loadHistory();
    await this.loadAssertions();
    await this.checkForPickedElement();
    this.updateUI();
  }

  /**
   * Detect if running inside the floating panel iframe
   * and set up panel-specific behavior
   */
  setupPanelMode() {
    if (!this.isPanelMode) return;
    document.body.classList.add('panel-mode');
    document.querySelector('.header h1').classList.add('visually-hidden');
  }

  /**
   * Close or minimize the UI — in panel mode minimize instead of closing
   */
  closeUI() {
    if (this.isPanelMode) {
      window.parent.postMessage({ type: 'flowscribe-minimize' }, '*');
    } else {
      window.close();
    }
  }

  /**
   * Check if there's a picked element from element picker
   * This handles the case where popup was closed during element selection
   */
  async checkForPickedElement() {
    try {
      const result = await chrome.storage.local.get(['pickedElement', 'pickedElementTimestamp']);

      if (result.pickedElement && result.pickedElementTimestamp) {
        // Only use if picked within last 30 seconds
        const age = Date.now() - result.pickedElementTimestamp;
        if (age < 30000) {
          Logger.log('Found recently picked element:', result.pickedElement);

          // Switch to assertions tab and populate form
          this.switchTab('assertions');
          this.handleElementPicked(result.pickedElement);

          // Clear the stored element
          await chrome.storage.local.remove(['pickedElement', 'pickedElementTimestamp']);

        } else {
          // Clear old data
          await chrome.storage.local.remove(['pickedElement', 'pickedElementTimestamp']);
        }
      }
    } catch (error) {
      Logger.error('Failed to check for picked element:', error);
    }
  }

  bindElements() {
    // Status elements
    this.statusDot = document.getElementById('statusDot');
    this.statusText = document.getElementById('statusText');
    this.actionCount = document.getElementById('actionCount');
    this.assertionCountEl = document.getElementById('assertionCount');
    this.duration = document.getElementById('duration');

    // Session info
    this.sessionUrl = document.getElementById('sessionUrl');

    // Framework selection
    this.frameworkInputs = document.querySelectorAll('input[name="framework"]');

    // Control buttons
    this.recorderControls = document.getElementById('recorderControls');
    this.startRecordingBtn = document.getElementById('startRecordingBtn');
    this.pauseRecordingBtn = document.getElementById('pauseRecordingBtn');
    this.stopRecordingBtn = document.getElementById('stopRecordingBtn');
    this.generateScriptBtn = document.getElementById('generateScriptBtn');

    // Quick assertion
    this.addAssertionBtn = document.getElementById('addAssertionBtn');

    // Tab navigation
    this.tabBtns = document.querySelectorAll('.tab-btn');
    this.tabContents = document.querySelectorAll('.tab-content');

    // Assertion Builder elements
    this.pickElementBtn = document.getElementById('pickElementBtn');
    this.pickerStatus = document.getElementById('pickerStatus');
    this.cancelPickerBtn = document.getElementById('cancelPickerBtn');
    this.assertionForm = document.getElementById('assertionForm');
    this.selectorType = document.getElementById('selectorType');
    this.elementSelector = document.getElementById('elementSelector');
    this.assertionTypeInputs = document.querySelectorAll('input[name="assertionType"]');
    this.assertionValueGroup = document.getElementById('assertionValueGroup');
    this.assertionValueLabel = document.getElementById('assertionValueLabel');
    this.assertionValue = document.getElementById('assertionValue');
    this.attributeNameGroup = document.getElementById('attributeNameGroup');
    this.attributeName = document.getElementById('attributeName');
    this.comparisonGroup = document.getElementById('comparisonGroup');
    this.comparisonType = document.getElementById('comparisonType');
    this.addAssertionFormBtn = document.getElementById('addAssertionFormBtn');
    this.clearAssertionFormBtn = document.getElementById('clearAssertionFormBtn');
    this.assertionsList = document.getElementById('assertionsList');
    this.assertionsEmpty = document.getElementById('assertionsEmpty');
    this.assertionListCount = document.getElementById('assertionListCount');

    // History elements
    this.historyList = document.getElementById('historyList');
    this.historyEmpty = document.getElementById('historyEmpty');
    this.historyCount = document.getElementById('historyCount');
    this.clearHistoryBtn = document.getElementById('clearHistoryBtn');
    this.showAllHistoryBtn = document.getElementById('showAllHistoryBtn');
    this.historyRecordBtn = document.getElementById('historyRecordBtn');

    // Modals
    this.settingsModal = document.getElementById('settingsModal');
    this.scriptModal = document.getElementById('scriptModal');
    this.scriptContent = document.getElementById('scriptContent');

    // Settings elements
    this.settingsBtn = document.getElementById('settingsBtn');
    this.closeSettingsBtn = document.getElementById('closeSettingsBtn');
    this.saveSettingsBtn = document.getElementById('saveSettingsBtn');
    this.resetSettingsBtn = document.getElementById('resetSettingsBtn');

    // Enhanced settings
    this.enableNetworkRecording = document.getElementById('enableNetworkRecording');
    this.enablePOMGeneration = document.getElementById('enablePOMGeneration');
    this.includeScreenshots = document.getElementById('includeScreenshots');
    this.aiFallbackNotice = document.getElementById('aiFallbackNotice');
    this.aiFallbackMessage = document.getElementById('aiFallbackMessage');
    this.aiSettings = new AISettingsForm();
    this.dockInPageBtn = document.getElementById('dockInPageBtn');
    this.themeToggleBtn = document.getElementById('themeToggleBtn');

    // Script modal elements
    this.closeScriptBtn = document.getElementById('closeScriptBtn');
    this.copyScriptBtn = document.getElementById('copyScriptBtn');
    this.downloadScriptBtn = document.getElementById('downloadScriptBtn');
    this.downloadPOMBtn = document.getElementById('downloadPOMBtn');

    // Actions list elements
    this.actionsToolbar = document.getElementById('actionsToolbar');
    this.actionsList = document.getElementById('actionsList');
    this.actionsEmpty = document.getElementById('actionsEmpty');
    this.actionListCount = document.getElementById('actionListCount');
    this.actionsBody = document.getElementById('actionsBody');
    this.toggleActionsBtn = document.getElementById('toggleActionsBtn');
    this.clearActionsBtn = document.getElementById('clearActionsBtn');
    this.actionsFilterBar = document.getElementById('actionsFilterBar');

    // UI elements
    this.loadingModal = document.getElementById('loadingModal');
    this.loadingMessage = document.getElementById('loadingMessage');
    this.stopGenerationBtn = document.getElementById('stopGenerationBtn');

    // Footer links
    this.helpLink = document.getElementById('helpLink');
    this.privacyLink = document.getElementById('privacyLink');
  }

  setupEventListeners() {
    // Tab navigation
    this.tabBtns.forEach(btn => {
      btn.addEventListener('click', () => this.switchTab(btn.dataset.tab));
      btn.addEventListener('keydown', (e) => this.handleTabKeydown(e));
    });

    this.frameworkInputs.forEach(input => {
      input.addEventListener('change', () => this.selectFramework(input.value));
    });

    // Control buttons
    this.startRecordingBtn.addEventListener('click', () => this.startRecording());
    this.pauseRecordingBtn.addEventListener('click', () => this.pauseRecording());
    this.stopRecordingBtn.addEventListener('click', () => this.stopRecording());
    this.generateScriptBtn.addEventListener('click', () => this.generateScript());

    // Quick assertion button
    if (this.addAssertionBtn) {
      this.addAssertionBtn.addEventListener('click', () => this.startQuickAssertion());
    }

    // Assertion Builder - Mode toggle
    if (this.pickElementBtn) {
      this.pickElementBtn.addEventListener('click', () => this.startElementPicker());
    }
    if (this.cancelPickerBtn) {
      this.cancelPickerBtn.addEventListener('click', () => this.cancelElementPicker());
    }

    this.assertionTypeInputs.forEach(input => {
      input.addEventListener('change', () => this.selectAssertionType(input.value));
    });

    // Assertion form buttons
    this.assertionForm.addEventListener('submit', (e) => {
      e.preventDefault();
      this.addAssertion();
    });
    this.elementSelector.addEventListener('input', () => this.updateAssertionEmphasis());
    if (this.clearAssertionFormBtn) {
      this.clearAssertionFormBtn.addEventListener('click', () => this.clearAssertionForm());
    }

    // History
    if (this.clearHistoryBtn) {
      this.clearHistoryBtn.addEventListener('click', () => this.clearHistory());
    }
    this.showAllHistoryBtn.addEventListener('click', () => {
      this.showAllHistory = true;
      this.renderHistory();
    });
    this.historyRecordBtn.addEventListener('click', () => this.switchTab('record', { focus: true }));

    // Settings modal
    this.settingsBtn.addEventListener('click', () => this.openSettings());
    this.closeSettingsBtn.addEventListener('click', () => this.closeSettings());
    this.saveSettingsBtn.addEventListener('click', () => this.saveSettings());
    this.resetSettingsBtn.addEventListener('click', () => this.resetSettings());

    // Open the in-page floating panel (the alternate UI) for the active tab.
    if (this.dockInPageBtn) {
      this.dockInPageBtn.addEventListener('click', () => this.dockInPage());
    }

    // Light / dark theme toggle.
    if (this.themeToggleBtn) {
      this.themeToggleBtn.addEventListener('click', () => this.toggleTheme());
    }

    // Stop an in-progress script generation.
    if (this.stopGenerationBtn) {
      this.stopGenerationBtn.addEventListener('click', () => this.stopGeneration());
      // Esc on the progress dialog means the same as the button.
      this.loadingModal.addEventListener('cancel', (e) => {
        e.preventDefault();
        this.stopGeneration();
      });
    }

    // Script modal
    this.closeScriptBtn.addEventListener('click', () => this.closeScriptModal());
    this.copyScriptBtn.addEventListener('click', () => this.copyScript());
    this.downloadScriptBtn.addEventListener('click', () => this.downloadScript());
    this.downloadPOMBtn.addEventListener('click', () => this.downloadPOMFiles());
    // Actions list events
    this.toggleActionsBtn.addEventListener('click', () => this.toggleActionsList());
    this.clearActionsBtn.addEventListener('click', () => this.clearActionsList());

    // Footer links
    this.helpLink.addEventListener('click', (e) => {
      e.preventDefault();
      chrome.tabs.create({ url: chrome.runtime.getURL('help.html') });
    });

    this.privacyLink.addEventListener('click', (e) => {
      e.preventDefault();
      chrome.tabs.create({ url: chrome.runtime.getURL('privacy.html') });
    });

    // Modal overlay clicks
    this.settingsModal.addEventListener('click', (e) => {
      if (e.target === this.settingsModal) this.closeSettings();
    });

    this.scriptModal.addEventListener('click', (e) => {
      if (e.target === this.scriptModal) this.closeScriptModal();
    });

    // Listen for updates from background script
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (message.type === 'RECORDING_STATUS_CHANGED') {
        this.handleRecordingStatusChange(message);
      } else if (message.type === 'ACTIONS_UPDATED') {
        this.handleActionsUpdate(message);
      } else if (message.type === 'ELEMENT_PICKED') {
        this.handleElementPicked(message.data);
      } else if (message.type === 'REQUEST_AI_ENHANCEMENT') {
        this.handleAIEnhancementRequest(message.data, sendResponse);
        return true;
      }
    });
  }

  // ===== Tab Navigation =====
  switchTab(tabId, { focus = false } = {}) {
    this.tabBtns.forEach(btn => {
      const isActive = btn.dataset.tab === tabId;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', String(isActive));
      btn.tabIndex = isActive ? 0 : -1;
      if (isActive && focus) btn.focus();
    });

    this.tabContents.forEach(content => {
      content.hidden = content.id !== `tab-${tabId}`;
    });

    this.currentTab = tabId;

    // Refresh content based on tab
    if (tabId === 'history') {
      this.renderHistory();
    } else if (tabId === 'assertions') {
      this.renderAssertionsList();
    }
  }

  handleTabKeydown(event) {
    const tabs = [...this.tabBtns];
    const current = tabs.indexOf(event.currentTarget);
    const target = {
      ArrowRight: tabs[(current + 1) % tabs.length],
      ArrowLeft: tabs[(current - 1 + tabs.length) % tabs.length],
      Home: tabs[0],
      End: tabs[tabs.length - 1]
    }[event.key];
    if (!target) return;
    event.preventDefault();
    this.switchTab(target.dataset.tab, { focus: true });
  }

  // ===== Framework Selection =====
  selectFramework(framework) {
    this.setFramework(framework);
    this.saveFrameworkPreference();
  }

  setFramework(framework) {
    this.selectedFramework = framework;
    this.frameworkInputs.forEach(input => {
      input.checked = input.value === framework;
    });
  }

  // ===== Assertion Builder =====
  async startElementPicker() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab) {
        this.showToast('No active tab found', 'error');
        return;
      }

      // Send message to content script to start picker
      await chrome.tabs.sendMessage(tab.id, { type: 'START_ELEMENT_PICKER' });

      this.isPickerActive = true;
      this.updatePickerUI();

    } catch (error) {
      Logger.error('Failed to start element picker:', error);
      this.showToast('Could not start the picker on this page. Reload the page and try again.', 'error');
    }
  }


  async cancelElementPicker() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab) {
        chrome.tabs.sendMessage(tab.id, { type: 'STOP_ELEMENT_PICKER' }).catch(() => {});
      }
    } catch (e) {
      // Ignore errors when stopping picker
    }

    this.isPickerActive = false;
    this.updatePickerUI();
  }

  updatePickerUI() {
    this.pickerStatus.hidden = !this.isPickerActive;
    this.pickElementBtn.hidden = this.isPickerActive;
  }

  // One primary action at a time: pick first, then add once there is a selector.
  updateAssertionEmphasis() {
    const hasSelector = this.elementSelector.value.trim() !== '';
    this.pickElementBtn.classList.toggle('btn-primary', !hasSelector);
    this.addAssertionFormBtn.classList.toggle('btn-primary', hasSelector);
  }

  handleElementPicked(elementData) {
    this.isPickerActive = false;
    this.updatePickerUI();

    // Populate form with picked element data
    if (elementData) {
      // Set selector based on priority
      if (elementData.testId) {
        this.selectorType.value = 'testid';
        this.elementSelector.value = elementData.testId;
      } else if (elementData.id) {
        this.selectorType.value = 'css';
        this.elementSelector.value = `#${elementData.id}`;
      } else if (elementData.cssSelector) {
        this.selectorType.value = 'css';
        this.elementSelector.value = elementData.cssSelector;
      } else if (elementData.xpath) {
        this.selectorType.value = 'xpath';
        this.elementSelector.value = elementData.xpath;
      }

      // Pre-fill value if element has text content
      if (elementData.textContent && this.selectedAssertionType === 'text') {
        this.assertionValue.value = elementData.textContent.trim().substring(0, 100);
      }

      // Pre-fill value for input elements
      if (elementData.value && this.selectedAssertionType === 'value') {
        this.assertionValue.value = elementData.value;
      }

      this.showAssertionErrors({});
      this.updateAssertionEmphasis();
      this.showToast('Element selected. Choose what to check.', 'success');
    }
  }

  selectAssertionType(type) {
    this.selectedAssertionType = type;
    this.assertionTypeInputs.forEach(input => {
      input.checked = input.value === type;
    });
    this.showAssertionErrors({});
    this.updateAssertionFormFields(type);
  }

  updateAssertionFormFields(type) {
    // visible, hidden, enabled and disabled need no extra fields
    const field = {
      text: { label: 'Expected text', inputMode: 'text' },
      value: { label: 'Expected value (leave empty to check for an empty field)', inputMode: 'text' },
      attribute: { label: 'Expected attribute value', inputMode: 'text' },
      count: { label: 'Expected number of elements', inputMode: 'numeric' }
    }[type];

    this.assertionValueGroup.hidden = !field;
    this.attributeNameGroup.hidden = type !== 'attribute';
    this.comparisonGroup.hidden = !field || type === 'count';
    if (field) {
      this.assertionValueLabel.textContent = field.label;
      this.assertionValue.inputMode = field.inputMode;
    }
  }

  /** Show each message under its field, and move focus to the first one. */
  showAssertionErrors(errors) {
    const fields = {
      selector: this.elementSelector,
      attributeName: this.attributeName,
      value: this.assertionValue
    };
    let firstInvalid = null;
    Object.entries(fields).forEach(([name, input]) => {
      const message = errors[name] || '';
      const errorEl = document.getElementById(`${input.id}Error`);
      errorEl.textContent = message;
      errorEl.hidden = !message;
      input.setAttribute('aria-invalid', String(Boolean(message)));
      if (message && !firstInvalid) firstInvalid = input;
    });
    firstInvalid?.focus();
  }

  addAssertion() {
    const selector = this.elementSelector.value.trim();
    const errors = validateAssertion({
      selector,
      type: this.selectedAssertionType,
      value: this.assertionValue.value.trim(),
      attributeName: this.attributeName.value.trim(),
      comparison: this.comparisonType.value
    });
    this.showAssertionErrors(errors);
    if (Object.keys(errors).length > 0) return;

    const assertion = {
      id: Date.now(),
      selectorType: this.selectorType.value,
      selector: selector,
      type: this.selectedAssertionType,
      value: this.assertionValue?.value?.trim() || null,
      attributeName: this.attributeName?.value?.trim() || null,
      comparison: this.comparisonType?.value || 'equals',
      timestamp: new Date().toISOString()
    };

    this.assertions.push(assertion);
    this.commitAssertions();
    this.clearAssertionForm();
    this.showToast('Assertion added', 'success');
  }

  clearAssertionForm() {
    this.elementSelector.value = '';
    this.assertionValue.value = '';
    if (this.attributeName) this.attributeName.value = '';
    if (this.comparisonType) this.comparisonType.value = 'equals';
    this.showAssertionErrors({});
    this.updateAssertionEmphasis();
  }

  deleteAssertion(id) {
    const index = this.assertions.findIndex(a => a.id === id);
    if (index === -1) return;
    const [removed] = this.assertions.splice(index, 1);
    this.commitAssertions();
    this.showUndoToast('Assertion deleted', () => {
      this.assertions = restoreAt(this.assertions, removed, index);
      this.commitAssertions();
    });
  }

  commitAssertions() {
    this.saveAssertions();
    this.renderAssertionsList();
    this.updateAssertionCount();
  }

  renderAssertionsList() {
    if (!this.assertionsList) return;

    const isEmpty = this.assertions.length === 0;
    this.assertionsList.hidden = isEmpty;
    this.assertionsEmpty.hidden = !isEmpty;
    this.assertionListCount.textContent = this.assertions.length;

    this.assertionsList.innerHTML = this.assertions.map(assertion => {
      const selector = escapeHtml(assertion.selector);
      const summary = escapeHtml(this.describeAssertion(assertion));
      return `
      <li>
        <div class="assertion-info">
          <span class="assertion-summary truncate" title="${summary}">${summary}</span>
          <code class="truncate" title="${selector}">${selector}</code>
        </div>
        <button type="button" class="btn btn-icon delete-assertion" data-id="${assertion.id}" title="Delete" aria-label="Delete assertion on ${selector}">${icon('trash')}</button>
      </li>
    `;
    }).join('');

    // Add delete event listeners
    this.assertionsList.querySelectorAll('.delete-assertion').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = parseInt(btn.dataset.id);
        this.deleteAssertion(id);
      });
    });
  }

  describeAssertion({ type, value, attributeName, comparison }) {
    const verb = {
      equals: 'equals', contains: 'contains', startsWith: 'starts with', endsWith: 'ends with', matches: 'matches'
    }[comparison] || 'equals';
    switch (type) {
      case 'text': return `Text ${verb} "${value ?? ''}"`;
      case 'value': return `Value ${verb} "${value ?? ''}"`;
      case 'attribute': return `${attributeName ?? 'Attribute'} ${verb} "${value ?? ''}"`;
      case 'count': return `Count is ${value ?? ''}`;
      default: return `Is ${type}`;
    }
  }

  async saveAssertions() {
    try {
      await chrome.storage.local.set({ assertions: this.assertions });
    } catch (error) {
      Logger.error('Failed to save assertions:', error);
    }
  }

  async loadAssertions() {
    try {
      const result = await chrome.storage.local.get('assertions');
      this.assertions = result.assertions || [];
      this.renderAssertionsList();
      this.updateAssertionCount();
    } catch (error) {
      Logger.error('Failed to load assertions:', error);
      this.assertions = [];
    }
  }

  updateAssertionCount() {
    if (this.assertionCountEl) {
      this.assertionCountEl.textContent = pluralize(this.assertions.length, 'assertion');
    }
  }

  // ===== Quick Assertion During Recording =====
  startQuickAssertion() {
    this.switchTab('assertions');
    this.startElementPicker();
  }

  updateQuickAssertionVisibility() {
    this.addAssertionBtn.hidden = !this.isRecording;
  }

  // ===== History Management =====
  async loadHistory() {
    try {
      const result = await chrome.storage.local.get('recordingHistory');
      this.history = result.recordingHistory || [];
      this.renderHistory();
    } catch (error) {
      Logger.error('Failed to load history:', error);
      this.history = [];
    }
  }

  renderHistory() {
    if (!this.historyList) return;

    const total = this.history.length;
    const visible = this.showAllHistory ? this.history : this.history.slice(0, HISTORY_PREVIEW_COUNT);

    this.historyCount.textContent = total;
    this.historyList.hidden = total === 0;
    this.clearHistoryBtn.hidden = total === 0;
    this.historyEmpty.hidden = total > 0;
    this.showAllHistoryBtn.hidden = visible.length === total;
    this.showAllHistoryBtn.textContent = `Show all ${total} recordings`;

    this.historyList.innerHTML = visible.map(session => {
      const date = new Date(session.timestamp || session.startTime);
      const when = date.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
      const actionCount = session.actions?.length || session.actionCount || 0;
      const id = escapeHtml(session.id);
      const url = escapeHtml(this.formatUrlForDisplay(session.url));

      return `
        <li>
          <button type="button" class="history-open" data-id="${id}">
            <span class="history-info">
              <span class="history-url truncate" title="${escapeHtml(session.url)}">${url}</span>
              <span class="history-meta">${escapeHtml(when)}, ${pluralize(actionCount, 'action')}</span>
            </span>
            <span class="history-cta">Open</span>
          </button>
          <button type="button" class="btn btn-icon delete-session" data-id="${id}" title="Delete" aria-label="Delete recording of ${url}">${icon('trash')}</button>
        </li>
      `;
    }).join('');

    this.historyList.querySelectorAll('.history-open').forEach(btn => {
      btn.addEventListener('click', () => this.loadSession(btn.dataset.id));
    });
    this.historyList.querySelectorAll('.delete-session').forEach(btn => {
      btn.addEventListener('click', () => this.deleteSession(btn.dataset.id));
    });
  }

  formatUrlForDisplay(url) {
    if (!url) return 'Unknown URL';
    try {
      const urlObj = new URL(url);
      const path = urlObj.pathname === '/' ? '' : urlObj.pathname;
      return `${urlObj.host}${path}`;
    } catch {
      return url;
    }
  }

  async loadSession(sessionId) {
    const session = this.history.find(s => s.id === sessionId);
    if (!session) {
      this.showToast('Session not found', 'error');
      return;
    }
    if (this.isRecording) {
      this.showToast('Stop the current recording before opening another one.', 'error');
      return;
    }

    this.currentSession = session;
    this.actions = [...(session.actions || [])];
    this.switchTab('record', { focus: true });
    this.updateUI();
    this.showToast(`Opened recording with ${pluralize(this.actions.length, 'action')}`, 'success');
  }

  async deleteSession(sessionId) {
    const index = this.history.findIndex(s => s.id === sessionId);
    if (index === -1) return;
    const [removed] = this.history.splice(index, 1);
    await this.commitHistory();
    this.showUndoToast('Recording deleted', () => {
      this.history = restoreAt(this.history, removed, index);
      return this.commitHistory();
    });
  }

  async commitHistory() {
    this.renderHistory();
    try {
      await chrome.storage.local.set({ recordingHistory: this.history });
    } catch (error) {
      Logger.error('Failed to save history:', error);
      this.showToast('Could not save the change to your history.', 'error');
    }
  }

  async clearHistory() {
    const confirmed = await confirmDialog({
      title: 'Clear all history?',
      message: `This deletes ${pluralize(this.history.length, 'recording')}. You cannot undo it.`,
      confirmLabel: 'Clear history',
      danger: true
    });
    if (!confirmed) return;

    this.history = [];
    this.showAllHistory = false;
    await this.commitHistory();
    this.showToast('History cleared', 'success');
  }

  // ===== Settings Management =====
  async loadSettings() {
    try {
      const response = await chrome.runtime.sendMessage({ type: 'GET_SETTINGS' });
      if (response && response.success && response.settings) {
        this.settings = response.settings;
        this.applySettings();
      } else {
        this.settings = this.getDefaultSettings();
      }
    } catch (error) {
      Logger.error('Failed to load settings:', error);
      this.settings = this.getDefaultSettings();
    }
  }

  getDefaultSettings() {
    return {
      selectedFramework: 'playwright',
      enableAI: false,
      aiProvider: 'openai',
      aiModel: '',
      apiKeys: {},
      customBaseUrl: '',
      enableNetworkRecording: true,
      enablePOMGeneration: true,
    };
  }

  applySettings() {
    // Apply framework setting
    this.setFramework(this.settings.selectedFramework || 'playwright');

    // Apply enhanced settings
    if (this.enableNetworkRecording) this.enableNetworkRecording.checked = this.settings.enableNetworkRecording !== false;
    if (this.enablePOMGeneration) this.enablePOMGeneration.checked = this.settings.enablePOMGeneration !== false;
    if (this.includeScreenshots) this.includeScreenshots.checked = this.settings.includeScreenshots || false;

    this.aiSettings.load(this.settings);
  }

  async loadCurrentState() {
    try {
      const response = await chrome.runtime.sendMessage({ type: 'GET_CURRENT_SESSION' });

      if (response && response.success && response.session) {
        this.currentSession = response.session;
        Object.assign(this, getSessionFlags(response.session.status));
        this.actions = response.session.actions || [];

        if (this.isRecording) this.startDurationTimer();
      }
    } catch (error) {
      Logger.error('Failed to load current state:', error);
    }
  }

  updateUI() {
    this.updateStatus();
    this.updateStats();
    this.updateButtons();
    this.updateSessionInfo();
    this.updateActionsList();
    this.updateQuickAssertionVisibility();
    this.updateAssertionCount();
  }

  getView() {
    return getRecorderView({
      isRecording: this.isRecording,
      isPaused: this.isPaused,
      actionCount: this.actions.length
    });
  }

  updateStatus() {
    const { state, label } = this.getView();
    // The dot marks one real state: this page is being recorded right now.
    this.statusDot.hidden = state !== 'recording';
    if (this.statusText.textContent !== label) this.statusText.textContent = label;
  }

  updateStats() {
    this.actionCount.textContent = pluralize(this.actions.length, 'action');
    this.updateDuration();
  }

  updateDuration() {
    this.duration.textContent = formatDuration(getElapsed(this.currentSession));
  }

  /** Show only the buttons that apply now, with the main one first. */
  updateButtons() {
    const { state, buttons } = this.getView();
    if (this.recorderControls.dataset.state === state) return;
    this.recorderControls.dataset.state = state;

    const hadFocus = this.recorderControls.contains(document.activeElement);
    const elements = {
      start: this.startRecordingBtn,
      stop: this.stopRecordingBtn,
      pause: this.pauseRecordingBtn,
      resume: this.pauseRecordingBtn,
      generate: this.generateScriptBtn
    };
    Object.values(elements).forEach(btn => { btn.hidden = true; });

    buttons.forEach((name, index) => {
      const btn = elements[name];
      btn.hidden = false;
      btn.classList.toggle('btn-primary', index === 0 && name !== 'stop');
      btn.classList.toggle('btn-danger', index === 0 && name === 'stop');
      this.recorderControls.append(btn);
    });

    this.setButtonLabel(this.pauseRecordingBtn, state === 'paused' ? 'Resume' : 'Pause');
    this.pauseRecordingBtn.querySelector('use').setAttribute('href', state === 'paused' ? '#i-play' : '#i-pause');
    this.setButtonLabel(this.startRecordingBtn, state === 'complete' ? 'Record again' : 'Start recording');
    if (hadFocus) elements[buttons[0]].focus();
  }

  setButtonLabel(button, label) {
    button.querySelector('.btn-label').textContent = label;
  }

  setBusy(button, isBusy) {
    button.setAttribute('aria-busy', String(isBusy));
    button.disabled = isBusy;
  }

  updateSessionInfo() {
    const url = this.currentSession?.url;
    this.sessionUrl.hidden = !url;
    this.sessionUrl.textContent = url ? this.formatUrlForDisplay(url) : '';
    this.sessionUrl.title = url || '';
  }

  startDurationTimer() {
    this.stopDurationTimer();
    this.durationTimer = setInterval(() => {
      if (!this.isRecording || this.isPaused) return;
      this.updateDuration();
      this.refreshLiveActions();
    }, LIVE_REFRESH_MS);
  }

  // The recorder writes to the background session, so pull new actions in while
  // this panel stays open. Existing rows keep their ids and on/off state.
  async refreshLiveActions() {
    const knownCount = this.actions.length;
    try {
      const response = await chrome.runtime.sendMessage({ type: 'GET_CURRENT_SESSION' });
      const session = response?.session;
      if (!session || session.id !== this.currentSession?.id || !this.isRecording) return;
      // The list was edited while the request was in flight; the next tick catches up.
      if (this.actions.length !== knownCount) return;
      const added = (session.actions || []).slice(knownCount);
      const changed = applyNewerValues(this.actions, session.actions || []);
      if (added.length === 0 && !changed) return;
      this.actions.push(...added);
      this.updateUI();
    } catch (error) {
      Logger.warn('Could not refresh live actions:', error);
    }
  }

  stopDurationTimer() {
    if (this.durationTimer) {
      clearInterval(this.durationTimer);
      this.durationTimer = null;
    }
  }

  // ===== Recording Controls =====
  async startRecording() {
    try {
      this.setBusy(this.startRecordingBtn, true);

      const [currentTab] = await chrome.tabs.query({ active: true, currentWindow: true });

      if (!currentTab) {
        throw new Error('No active tab found');
      }

      const response = await chrome.runtime.sendMessage({
        type: 'START_RECORDING_SESSION',
        data: {
          framework: this.selectedFramework,
          tabId: currentTab.id,
          url: currentTab.url,
          title: currentTab.title
        }
      });

      if (!response.success) {
        throw new Error(response.error || 'Failed to start recording');
      }

      this.isRecording = true;
      this.isPaused = false;
      this.currentSession = {
        id: response.sessionId, status: 'recording', url: currentTab.url, title: currentTab.title, startTime: Date.now()
      };
      this.actions = [];
      this.disabledActionIds.clear();
      this.hiddenActionTypes.clear();

      this.updateUI();
      this.startDurationTimer();
      this.showToast('Recording. Use the page as you normally would.', 'success');

      // Close popup (or minimize panel) so the recording pill is visible on the web page
      this.closeUI();

    } catch (error) {
      this.showToast(`Could not start recording. ${error.message}`, 'error');
      Logger.error('Failed to start recording:', error);
    } finally {
      this.setBusy(this.startRecordingBtn, false);
    }
  }

  async pauseRecording() {
    try {
      const messageType = this.isPaused ? 'RESUME_RECORDING' : 'PAUSE_RECORDING';

      const response = await chrome.runtime.sendMessage({ type: messageType });

      if (!response.success) {
        throw new Error(response.error || `Failed to ${this.isPaused ? 'resume' : 'pause'} recording`);
      }

      this.isPaused = !this.isPaused;
      if (this.currentSession) {
        this.currentSession.status = this.isPaused ? 'paused' : 'recording';
        if (this.isPaused) this.currentSession.pausedTime = Date.now();
      }
      this.updateUI();

      const action = this.isPaused ? 'paused' : 'resumed';
      this.showToast(`Recording ${action}`, 'info');

    } catch (error) {
      this.showToast(error.message, 'error');
      Logger.error('Failed to pause recording:', error);
    }
  }

  async stopRecording() {
    try {
      this.setBusy(this.stopRecordingBtn, true);

      const response = await chrome.runtime.sendMessage({ type: 'STOP_RECORDING_SESSION' });

      if (!response.success) {
        throw new Error(response.error || 'Failed to stop recording');
      }

      this.isRecording = false;
      this.isPaused = false;
      this.currentSession = response.session;
      this.actions = [...(response.session.actions || [])];

      // Add to history
      await this.addToHistory(response.session);

      this.updateUI();
      this.stopDurationTimer();
      this.showToast(`Recording saved with ${pluralize(this.actions.length, 'action')}`, 'success');

    } catch (error) {
      this.showToast(`Could not stop recording. ${error.message}`, 'error');
      Logger.error('Failed to stop recording:', error);
    } finally {
      this.setBusy(this.stopRecordingBtn, false);
    }
  }

  async addToHistory(session) {
    const historyEntry = {
      id: session.id || Date.now().toString(),
      url: session.url,
      title: session.title,
      timestamp: session.startTime || Date.now(),
      startTime: session.startTime,
      endTime: session.endTime,
      actionCount: session.actions?.length || 0,
      actions: session.actions
    };

    this.history.unshift(historyEntry);
    this.history = this.history.slice(0, 50); // Keep last 50

    await chrome.storage.local.set({ recordingHistory: this.history });
  }

  // ===== Script Generation =====
  async generateScript() {
    const enabledActions = this.getEnabledActions();
    if (enabledActions.length === 0) {
      this.showToast('No actions are selected. Turn on at least one action or type.', 'error');
      return;
    }

    if (isAIReady(this.settings)) {
      const confirmed = await this.confirmAIUsage();
      if (!confirmed) return;
    }

    try {
      this._generationCancelled = false;
      this.loadingMessage.textContent = this.settings.enableAI
        ? `Generating script with ${getProviderName(this.settings)}`
        : 'Generating script';
      this.loadingModal.showModal();

      const response = await chrome.runtime.sendMessage({
        type: 'GENERATE_SCRIPT',
        data: {
          framework: this.selectedFramework,
          actions: enabledActions,
          assertions: this.assertions,
          options: {
            includeAssertions: this.assertions.length > 0,
            includeNetworkAssertions: this.settings.enableNetworkRecording,
            generatePageObjects: this.settings.enablePOMGeneration,
            includeScreenshots: this.settings.includeScreenshots,
            addComments: true,
            testName: this.currentSession?.title || 'FlowScribe Test'
          }
        }
      });

      // User pressed Stop while this was in flight — discard the result.
      if (this._generationCancelled) {
        this._generationCancelled = false;
        return;
      }

      if (!response.success) {
        throw new Error(response.error || 'Failed to generate script');
      }

      const aiActuallyUsed = response.aiUsed !== false;
      const showAIFallback = this.settings.enableAI && !aiActuallyUsed;
      if (showAIFallback && this.aiFallbackMessage) {
        const reasons = {
          validation_failed: 'AI output failed validation',
          assertions_missing: 'The AI left out one or more of your assertions',
          api_error: 'AI API error',
          empty_response: 'AI returned empty response',
          not_configured: 'AI not configured'
        };
        const reason = reasons[response.fallbackReason] || 'AI generation failed';
        const detail = response.fallbackDetail ? ` (${response.fallbackDetail})` : '';
        this.aiFallbackMessage.textContent = `${reason}${detail}, so this script was made from the built-in template.`;
      }

      this.loadingModal.close();
      this.displayScript(response.script, showAIFallback, response.pomFiles || []);

    } catch (error) {
      this.loadingModal.close();
      this.showToast(`Could not generate the script. ${error.message}`, 'error');
      Logger.error('Failed to generate script:', error);
    }
  }

  displayScript(script, showAIFallback = false, pomFiles = []) {
    this.generatedScriptContent = script;
    this.pomFilesData = pomFiles;
    this.aiFallbackNotice.hidden = !showAIFallback;
    this.downloadPOMBtn.hidden = pomFiles.length === 0;
    this.downloadPOMBtn.textContent = `Page objects (${pomFiles.length})`;
    const language = this.getLanguageForFramework(this.selectedFramework);

    this.scriptContent.textContent = script;
    this.scriptContent.className = `language-${language}`;
    this.scriptContent.parentElement.className = `script-content line-numbers language-${language}`;

    // Run validation and render results
    const enabledActions = this.getEnabledActions();
    const validation = this.validateScript(script, this.selectedFramework, enabledActions);
    this.renderValidationResults(validation);

    // Line numbers are measured on screen, so highlight after opening.
    this.scriptModal.showModal();
    if (window.Prism) {
      Prism.highlightElement(this.scriptContent);
    }
  }

  validateScript(script, framework, actions) {
    const checks = [];

    // Check 1: Framework keywords
    const keywordMap = {
      playwright: { imports: [/@playwright\/test/, /require.*playwright/], actions: [/page\.goto\(/, /page\.locator\(/, /page\.getBy/, /\.click\(/, /\.fill\(/] },
      cypress: { imports: [/describe\(/, /it\(/], actions: [/cy\.visit\(/, /cy\.get\(/] },
      selenium: { imports: [/from selenium import/, /import org\.openqa\.selenium/, /require.*selenium/], actions: [/driver\.get\(/, /find_element/, /findElement/] },
      puppeteer: { imports: [/require.*puppeteer/, /puppeteer\.launch/], actions: [/page\.goto\(/, /page\.click\(/, /page\.type\(/] }
    };
    const kw = keywordMap[framework] || keywordMap.playwright;
    const hasImport = kw.imports.some(r => r.test(script));
    const hasAction = kw.actions.some(r => r.test(script));
    checks.push({
      name: 'Framework keywords',
      status: hasImport && hasAction ? 'pass' : (hasImport || hasAction ? 'warn' : 'fail'),
      label: hasImport && hasAction ? 'Framework keywords verified' : (hasImport || hasAction ? 'Partial framework match' : 'Missing framework keywords')
    });

    // Check 2: Completeness (setup / body / teardown)
    const structureMap = {
      playwright: { setup: [/import.*@playwright/, /test\(/], body: [/await\s+page\./, /\.click\(/, /\.fill\(/], teardown: [/\}\);?\s*$/] },
      cypress: { setup: [/describe\(/, /it\(/], body: [/cy\.visit\(/, /cy\.get\(/], teardown: [/\}\);?\s*\}\);?\s*$/] },
      selenium: { setup: [/webdriver\.Chrome\(/, /from selenium/], body: [/driver\.get\(/, /find_element/], teardown: [/driver\.quit\(\)/] },
      puppeteer: { setup: [/puppeteer\.launch/, /browser\.newPage/], body: [/page\.goto\(/, /page\.click\(/], teardown: [/browser\.close\(\)/] }
    };
    const st = structureMap[framework] || structureMap.playwright;
    const hasSetup = st.setup.some(r => r.test(script));
    const hasBody = st.body.some(r => r.test(script));
    const hasTeardown = st.teardown.some(r => r.test(script));
    const structScore = [hasSetup, hasBody, hasTeardown].filter(Boolean).length;
    checks.push({
      name: 'Completeness',
      status: structScore === 3 ? 'pass' : (structScore >= 2 ? 'warn' : 'fail'),
      label: structScore === 3 ? 'Setup, body, and teardown present' : (hasBody ? 'Incomplete structure (review setup/teardown)' : 'Missing test body')
    });

    // Check 3: Action coverage — pass/fail based on whether any steps exist, not yield %
    // Yield % is misleading for large recordings (recorder captures every keystroke, hover, focus)
    const stepPatterns = {
      playwright: /await\s+(?:page|expect|frame)\.\w+\(/g,
      cypress: /cy\.\w+\(/g,
      selenium: /(?:driver\.\w+\(|wait\.until|element\.\w+\()/g,
      puppeteer: /await\s+page\.\w+\(/g
    };
    const scriptLines = script.split('\n').filter(l => !l.trim().startsWith('//') && !l.trim().startsWith('#'));
    const stepCount = scriptLines.join('\n').match(stepPatterns[framework] || stepPatterns.playwright)?.length || 0;
    const totalRecorded = actions.length;
    checks.push({
      name: 'Action coverage',
      status: stepCount > 0 ? 'pass' : 'fail',
      label: stepCount > 0
        ? `${stepCount} test steps generated from ${totalRecorded} recorded events`
        : 'No test steps generated. Check the selected framework'
    });

    const overall = checks.some(c => c.status === 'fail') ? 'fail' : (checks.some(c => c.status === 'warn') ? 'warn' : 'pass');
    return { overall, checks };
  }

  renderValidationResults(validation) {
    const container = document.getElementById('validationSummary');
    if (!container) return;

    const icons = { pass: 'check', warn: 'warn', fail: 'error' };

    container.innerHTML = validation.checks.map(check =>
      `<div class="validation-row validation-${check.status}">
        ${icon(icons[check.status])}
        <span>${escapeHtml(check.label)}</span>
      </div>`
    ).join('');
  }

  getLanguageForFramework(framework) {
    const languageMap = {
      playwright: 'javascript',
      selenium: 'python',
      cypress: 'javascript',
      puppeteer: 'javascript'
    };
    return languageMap[framework] || 'javascript';
  }

  async copyScript() {
    try {
      await navigator.clipboard.writeText(this.scriptContent.textContent);
      this.showToast('Script copied', 'success');
    } catch (error) {
      const textArea = document.createElement('textarea');
      textArea.value = this.scriptContent.textContent;
      // Inside the dialog: the rest of the page is inert while it is open.
      this.scriptModal.appendChild(textArea);
      textArea.select();
      document.execCommand('copy');
      textArea.remove();
      this.showToast('Script copied', 'success');
    }
  }

  downloadFile(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  downloadScript() {
    if (!this.generatedScriptContent) {
      this.showToast('No script to download', 'error');
      return;
    }
    const ext = this.getFileExtension(this.selectedFramework);
    const filename = `flowscribe-test-${this.selectedFramework}.${ext}`;
    this.downloadFile(this.generatedScriptContent, filename, 'text/plain');
    this.showToast('Script downloaded', 'success');
  }

  downloadPOMFiles() {
    if (!this.pomFilesData || this.pomFilesData.length === 0) {
      this.showToast('No page objects to download', 'error');
      return;
    }
    for (const { filename, code } of this.pomFilesData) {
      this.downloadFile(code, filename, 'text/plain');
    }
    this.showToast(`Downloaded ${pluralize(this.pomFilesData.length, 'page object file')}`, 'success');
  }

  getFileExtension(framework) {
    const extensions = {
      playwright: 'spec.js',
      selenium: 'test.py',
      cypress: 'cy.js',
      puppeteer: 'test.js'
    };
    return extensions[framework] || 'js';
  }

  confirmAIUsage() {
    const provider = getProviderName(this.settings);
    return confirmDialog({
      title: `Send actions to ${provider}?`,
      message: `Your recorded actions${this.settings.includeScreenshots ? ' and page screenshots' : ''} will be sent to ${provider} to write the script. API charges may apply.`,
      confirmLabel: 'Send and generate'
    });
  }

  // ===== Settings Modal =====
  openSettings() {
    this.aiSettings.load(this.settings);
    this.settingsModal.showModal();
  }

  closeSettings() {
    this.settingsModal.close();
  }

  closeScriptModal() {
    this.scriptModal.close();
  }

  async loadTheme() {
    // theme.js already applied the system theme; a saved choice wins over it.
    this.applyTheme(document.documentElement.dataset.theme || 'dark');
    try {
      const { flowScribeTheme } = await chrome.storage.local.get(['flowScribeTheme']);
      if (flowScribeTheme) this.applyTheme(flowScribeTheme === 'light' ? 'light' : 'dark');
    } catch (error) {
      Logger.warn('Could not load the saved theme:', error);
    }
  }

  applyTheme(theme) {
    this.theme = theme;
    document.documentElement.setAttribute('data-theme', theme);
    // The button offers the theme you would switch to.
    const next = theme === 'light' ? 'dark' : 'light';
    this.themeToggleBtn.title = `Switch to ${next} theme`;
    this.themeToggleBtn.setAttribute('aria-label', `Switch to ${next} theme`);
    this.themeToggleBtn.querySelector('use').setAttribute('href', next === 'dark' ? '#i-moon' : '#i-sun');
  }

  toggleTheme() {
    const next = this.theme === 'light' ? 'dark' : 'light';
    this.applyTheme(next);
    chrome.storage.local.set({ flowScribeTheme: next }).catch(() => {});
  }

  stopGeneration() {
    this._generationCancelled = true;
    // Best-effort: tell the background to abort the in-flight AI request so we
    // don't keep burning tokens on a result we're going to discard.
    chrome.runtime.sendMessage({ type: 'CANCEL_GENERATION' }).catch(() => {});
    this.loadingModal.close();
    this.showToast('Generation stopped', 'info');
  }

  async dockInPage() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) return;
      await chrome.tabs.sendMessage(tab.id, { type: 'TOGGLE_PANEL' });
      this.showToast('Opened the floating panel in the page', 'success');
    } catch (e) {
      this.showToast('The floating panel cannot open on this page. Try a normal web page.', 'error');
    }
  }

  async saveSettings() {
    if (!this.aiSettings.validate()) return;
    try {
      const settings = {
        selectedFramework: this.selectedFramework,
        ...this.aiSettings.read(),
        enableNetworkRecording: this.enableNetworkRecording.checked,
        enablePOMGeneration: this.enablePOMGeneration.checked,
        includeScreenshots: this.includeScreenshots?.checked || false
      };

      const response = await chrome.runtime.sendMessage({
        type: 'UPDATE_SETTINGS',
        settings
      });

      if (response.success) {
        this.settings = { ...this.settings, ...settings };
        this.closeSettings();
        const aiIncomplete = settings.enableAI && !isAIReady(settings);
        this.showToast(aiIncomplete
          ? 'Settings saved. AI stays off until you add a key and choose a model.'
          : 'Settings saved', aiIncomplete ? 'info' : 'success');
      } else {
        throw new Error(response.error || 'Failed to save settings');
      }
    } catch (error) {
      this.showToast(`Failed to save settings: ${error.message}`, 'error');
    }
  }

  async resetSettings() {
    const confirmed = await confirmDialog({
      title: 'Reset settings?',
      message: 'All settings return to their defaults and your saved API keys are removed.',
      confirmLabel: 'Reset settings',
      danger: true
    });
    if (!confirmed) return;

    try {
      const defaultSettings = this.getDefaultSettings();
      const response = await chrome.runtime.sendMessage({
        type: 'UPDATE_SETTINGS',
        settings: defaultSettings
      });

      if (response.success) {
        this.settings = defaultSettings;
        this.applySettings();
        this.showToast('Settings reset to defaults', 'success');
      }
    } catch (error) {
      this.showToast(`Failed to reset settings: ${error.message}`, 'error');
    }
  }

  async saveFrameworkPreference() {
    try {
      await chrome.runtime.sendMessage({
        type: 'UPDATE_SETTINGS',
        settings: { selectedFramework: this.selectedFramework }
      });
    } catch (error) {
      Logger.error('Failed to save framework preference:', error);
    }
  }

  // ===== Event Handlers =====
  handleRecordingStatusChange(message) {
    this.isRecording = message.isRecording;
    this.isPaused = message.isPaused || false;
    this.updateUI();
  }

  handleActionsUpdate(message) {
    this.actions = message.actions || [];
    this.updateUI();
  }

  async handleAIEnhancementRequest(data, sendResponse) {
    try {
      Logger.log('Processing AI enhancement request...');

      const AIServiceModule = await import('../utils/ai-service.js');
      const AIService = AIServiceModule.default || AIServiceModule.AIService;

      const aiService = new AIService(true);

      await aiService.updateSettings({
        provider: data.settings.aiProvider,
        model: data.settings.aiModel,
        apiKey: data.settings.apiKey,
        enableAI: data.settings.enableAI
      });

      if (!aiService.isConfigured()) {
        throw new Error('AI service not properly configured');
      }

      const enhancedScript = await aiService.enhanceScript(
        data.actions,
        data.framework,
        data.options
      );

      sendResponse({ success: true, enhancedScript });

    } catch (error) {
      Logger.error('AI enhancement failed:', error);
      sendResponse({ success: false, error: error.message });
    }
  }

  // ===== Actions List Management =====
  // Assign a stable id to any action missing one so enable/disable state
  // survives deletes (array indices shift; ids do not).
  ensureActionIds() {
    this.actions.forEach(action => {
      if (action.id === undefined || action.id === null) {
        action.id = `a${this._nextActionId++}`;
      }
    });
  }

  getEnabledActions() {
    this.ensureActionIds();
    return this.actions.filter(action => {
      if (this.disabledActionIds.has(action.id)) return false;
      if (this.hiddenActionTypes.has(action.type)) return false;
      return true;
    });
  }

  updateActionsList() {
    this.ensureActionIds();
    const isEmpty = this.actions.length === 0;
    this.actionsList.hidden = isEmpty;
    this.actionsToolbar.hidden = isEmpty;
    this.actionsFilterBar.hidden = isEmpty;
    this.actionsEmpty.hidden = !isEmpty;
    this.actionsEmpty.textContent = this.isRecording
      ? 'Nothing captured yet. Click, type or navigate in the page and each step appears here.'
      : 'Start recording, then go through the flow you want to test. Each step appears here.';

    this.updateActionListCount();
    if (isEmpty) return;
    this.renderFilterBar();
    this.renderActionItems();
  }

  updateActionListCount() {
    const enabled = this.getEnabledActions().length;
    const total = this.actions.length;
    this.actionListCount.textContent = enabled < total ? `${enabled} of ${total}` : `${total}`;
  }

  renderFilterBar() {
    const typeCounts = {};
    this.actions.forEach(a => {
      typeCounts[a.type] = (typeCounts[a.type] || 0) + 1;
    });

    const focusedType = document.activeElement?.dataset?.actionType;
    this.actionsFilterBar.innerHTML = '';
    // Filtering a single type would only empty the list.
    this.actionsFilterBar.hidden = Object.keys(typeCounts).length < 2;

    Object.entries(typeCounts)
      .sort((a, b) => b[1] - a[1])
      .forEach(([type, count]) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'btn filter-chip';
        chip.dataset.actionType = type;
        chip.setAttribute('aria-pressed', String(!this.hiddenActionTypes.has(type)));
        chip.innerHTML = `${escapeHtml(type)} <span class="count">${count}</span>`;
        chip.addEventListener('click', () => {
          if (this.hiddenActionTypes.has(type)) {
            this.hiddenActionTypes.delete(type);
          } else {
            this.hiddenActionTypes.add(type);
          }
          this.updateActionsList();
        });
        this.actionsFilterBar.appendChild(chip);
        if (type === focusedType) chip.focus();
      });
  }

  renderActionItems() {
    this.actionsList.innerHTML = '';
    let groupNumber = 1;

    this.actions.forEach((action, index) => {
      // Insert group separator on timing gaps > 2s
      if (index > 0 && action.timeSinceLastAction > 2000) {
        groupNumber++;
        const sep = document.createElement('li');
        sep.className = 'action-group';
        const pauseText = (action.timeSinceLastAction / 1000).toFixed(1) + 's pause';
        sep.innerHTML = `<span>Group ${groupNumber}</span><span>${pauseText}</span>`;
        this.actionsList.appendChild(sep);
      }

      const li = document.createElement('li');
      const isDisabled = this.disabledActionIds.has(action.id);
      const isTypeHidden = this.hiddenActionTypes.has(action.type);
      li.className = isDisabled ? 'action-disabled' : '';
      li.hidden = isTypeHidden;
      li.setAttribute('data-id', action.id);

      const description = escapeHtml(this.getActionDescription(action));

      li.innerHTML = `
        <label class="action-toggle">
          <input type="checkbox" class="action-checkbox" ${isDisabled ? '' : 'checked'}>
          <span class="action-number">${index + 1}</span>
          <span class="action-description truncate" title="${description}">${description}</span>
        </label>
        <button type="button" class="btn btn-icon delete-action" title="Delete" aria-label="Delete action ${index + 1}">${icon('trash')}</button>
      `;

      li.querySelector('.action-checkbox').addEventListener('change', (e) => {
        if (e.target.checked) {
          this.disabledActionIds.delete(action.id);
          li.classList.remove('action-disabled');
        } else {
          this.disabledActionIds.add(action.id);
          li.classList.add('action-disabled');
        }
        this.updateActionListCount();
      });

      li.querySelector('.delete-action').addEventListener('click', (e) => {
        e.stopPropagation();
        this.deleteAction(action.id);
      });

      this.actionsList.appendChild(li);
    });
  }

  getActionDescription(action) {
    const element = action.element || action.target;
    const elementDesc = this.getElementDescription(element);

    switch (action.type) {
      case 'click': return `Click on ${elementDesc}`;
      case 'input': return `Type into ${elementDesc}`;
      case 'change': return `Change ${elementDesc}`;
      case 'navigate':
      case 'navigation': return `Navigate to ${this.formatUrlForDisplay(action.url)}`;
      case 'scroll': return `Scroll on page`;
      case 'hover': return `Hover over ${elementDesc}`;
      case 'submit': return `Submit form`;
      default: return `${action.type} on ${elementDesc}`;
    }
  }

  getElementDescription(element) {
    if (!element) return 'element';
    if (element.textContent?.trim()) return `"${element.textContent.trim().replace(/\s+/g, ' ').substring(0, 80)}"`;
    if (element.placeholder) return `[${element.placeholder}]`;
    if (element.id) return `#${element.id}`;
    if (element.tagName) return element.tagName.toLowerCase();
    return 'element';
  }

  toggleActionsList() {
    const expand = this.actionsBody.hidden;
    this.actionsBody.hidden = !expand;
    this.toggleActionsBtn.setAttribute('aria-expanded', String(expand));
    this.toggleActionsBtn.textContent = expand ? 'Collapse' : 'Expand';
  }

  async clearActionsList() {
    const confirmed = await confirmDialog({
      title: 'Clear all actions?',
      message: `This removes ${pluralize(this.actions.length, 'recorded action')} from the current recording. You cannot undo it.`,
      confirmLabel: 'Clear actions',
      danger: true
    });
    if (!confirmed) return;

    this.actions = [];
    this.disabledActionIds.clear();
    this.hiddenActionTypes.clear();
    if (!this.isRecording) this.currentSession = null;
    chrome.runtime.sendMessage({ type: 'CLEAR_ACTIONS' });
    this.updateUI();
    this.showToast('All actions cleared', 'success');
  }

  async deleteAction(id) {
    // Edits replace the stored list, so pick up anything just recorded first.
    if (this.isRecording) await this.refreshLiveActions();
    const index = this.actions.findIndex(a => a.id === id);
    if (index === -1) return;
    const [removed] = this.actions.splice(index, 1);
    const sessionId = this.currentSession?.id;
    this.commitActions();
    this.showUndoToast('Action deleted', async () => {
      if (this.isRecording) await this.refreshLiveActions();
      // A different recording may have been opened while the toast was up.
      if (this.currentSession?.id !== sessionId) return;
      this.actions = restoreAt(this.actions, removed, index);
      this.commitActions();
    });
  }

  commitActions() {
    chrome.runtime.sendMessage({ type: 'UPDATE_ACTIONS', actions: this.actions });
    this.updateUI();
  }

  // ===== UI Helpers =====
  showToast(message, type = 'info', action = null) {
    showToast(message, type, action);
  }

  showUndoToast(message, undo) {
    this.showToast(message, 'info', { label: 'Undo', run: undo });
  }
}

// Initialize when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
  window.flowScribeUI = new FlowScribeUI();
});
