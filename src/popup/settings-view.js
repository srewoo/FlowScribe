/**
 * settings-view.js: the settings dialog and the light or dark theme.
 */
import { isAIReady } from '../utils/ai-providers.js';
import { DEFAULT_SETTINGS } from '../utils/default-settings.js';
import { AISettingsForm } from './ai-settings.js';
import { byId, request } from './dom.js';
import { confirmDialog, showToast } from './feedback.js';

const CHECKBOXES = ['enableNetworkRecording', 'enablePOMGeneration', 'includeScreenshots', 'sendTypedValues'];

export class SettingsView {
  /** @param {() => void} onChange */
  constructor(onChange) {
    this.onChange = onChange;
    this.values = { ...DEFAULT_SETTINGS };
    this.modal = byId('settingsModal');
    this.ai = new AISettingsForm();
    this.themeButton = byId('themeToggleBtn');
    byId('settingsBtn').addEventListener('click', () => { this.fill(); this.modal.showModal(); });
    byId('closeSettingsBtn').addEventListener('click', () => this.modal.close());
    byId('saveSettingsBtn').addEventListener('click', () => this.save());
    byId('resetSettingsBtn').addEventListener('click', () => this.reset());
    this.modal.addEventListener('click', ({ target }) => { if (target === this.modal) this.modal.close(); });
    this.themeButton.addEventListener('click', () => this.toggleTheme());
  }

  async load() {
    await this.loadTheme();
    this.values = (await request('GET_SETTINGS')).settings;
    this.onChange();
  }

  fill() {
    CHECKBOXES.forEach(name => { byId(name).checked = Boolean(this.values[name]); });
    this.ai.load(this.values);
  }

  async update(changes) {
    this.values = (await request('UPDATE_SETTINGS', { settings: changes })).settings;
    this.onChange();
  }

  async save() {
    if (!this.ai.validate()) return;
    try {
      await this.update({ ...this.ai.read(), ...Object.fromEntries(CHECKBOXES.map(name => [name, byId(name).checked])) });
      this.modal.close();
      const isIncomplete = this.values.enableAI && !isAIReady(this.values);
      showToast(isIncomplete ? 'Settings saved. AI stays off until you add a key and choose a model.' : 'Settings saved', isIncomplete ? 'info' : 'success');
    } catch (error) {
      showToast(`Could not save the settings. ${error.message}`, 'error');
    }
  }

  async reset() {
    const confirmed = await confirmDialog({
      title: 'Reset settings?',
      message: 'All settings return to their defaults and your saved API keys are removed.',
      confirmLabel: 'Reset settings',
      danger: true
    });
    if (!confirmed) return;
    try {
      await this.update({ ...DEFAULT_SETTINGS });
      this.fill();
      showToast('Settings reset to defaults', 'success');
    } catch (error) {
      showToast(`Could not reset the settings. ${error.message}`, 'error');
    }
  }

  // ----- Theme -----

  async loadTheme() {
    // theme.js already applied the system theme; a saved choice wins over it.
    const { flowScribeTheme } = await chrome.storage.local.get('flowScribeTheme');
    this.applyTheme(flowScribeTheme || document.documentElement.dataset.theme || 'dark');
  }

  applyTheme(theme) {
    this.theme = theme === 'light' ? 'light' : 'dark';
    document.documentElement.dataset.theme = this.theme;
    // The button offers the theme you would switch to.
    const next = this.theme === 'light' ? 'dark' : 'light';
    this.themeButton.title = `Switch to ${next} theme`;
    this.themeButton.setAttribute('aria-label', `Switch to ${next} theme`);
    this.themeButton.querySelector('use').setAttribute('href', next === 'dark' ? '#i-moon' : '#i-sun');
  }

  toggleTheme() {
    this.applyTheme(this.theme === 'light' ? 'dark' : 'light');
    chrome.storage.local.set({ flowScribeTheme: this.theme }).catch(() => {});
  }
}
