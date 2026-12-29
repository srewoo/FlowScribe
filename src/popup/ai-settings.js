/**
 * The AI part of the settings dialog: provider, key, base URL and a model list
 * read live from the provider. Nothing is saved until the dialog is saved.
 */
import { normalizeBaseUrl } from '../utils/ai-providers.js';
import { pluralize } from './ui-logic.js';

const TYPING_DELAY_MS = 800;
const MIN_KEY_LENGTH = 8;

export class AISettingsForm {
  constructor() {
    const byId = (id) => document.getElementById(id);
    this.enabled = byId('enableAIToggle');
    this.config = byId('aiConfig');
    this.warning = byId('aiWarning');
    this.provider = byId('aiProvider');
    this.baseUrlField = byId('customBaseUrlField');
    this.baseUrl = byId('customBaseUrl');
    this.baseUrlError = byId('customBaseUrlError');
    this.keyLabel = byId('apiKeyLabel');
    this.key = byId('apiKey');
    this.revealButton = byId('toggleApiKeyBtn');
    this.testButton = byId('testApiKeyBtn');
    this.status = byId('apiKeyStatus');
    this.modelSelect = byId('aiModel');
    this.modelText = byId('aiModelText');
    this.keys = {};
    this.saved = {};
    this.requestId = 0;
    this.bindEvents();
  }

  get isCustom() { return this.provider.value === 'custom'; }

  bindEvents() {
    this.enabled.addEventListener('change', () => this.showConfig());
    this.provider.addEventListener('change', () => this.showProvider());
    this.revealButton.addEventListener('click', () => this.setKeyVisible(this.key.type === 'password'));
    this.testButton.addEventListener('click', () => this.loadModels({ announceMissing: true }));
    this.key.addEventListener('input', () => {
      this.keys[this.provider.value] = this.key.value.trim();
      this.loadModelsSoon();
    });
    this.baseUrl.addEventListener('input', () => {
      this.showBaseUrlError('');
      this.loadModelsSoon();
    });
  }

  /** Fill the form from saved settings, dropping anything typed but not saved. */
  load(settings) {
    this.saved = settings;
    this.keys = { ...settings.apiKeys };
    this.enabled.checked = Boolean(settings.enableAI);
    this.provider.value = settings.aiProvider || 'openai';
    this.baseUrl.value = settings.customBaseUrl || '';
    this.modelText.value = this.savedModel();
    this.setKeyVisible(false);
    this.showBaseUrlError('');
    this.showConfig();
  }

  read() {
    return {
      enableAI: this.enabled.checked,
      aiProvider: this.provider.value,
      aiModel: (this.modelText.hidden ? this.modelSelect.value : this.modelText.value).trim(),
      apiKeys: { ...this.keys },
      customBaseUrl: normalizeBaseUrl(this.baseUrl.value).url || this.baseUrl.value.trim()
    };
  }

  /** Show what must be fixed before saving. Returns true when there is nothing. */
  validate() {
    if (!this.enabled.checked || !this.isCustom) return true;
    const { error } = normalizeBaseUrl(this.baseUrl.value);
    this.showBaseUrlError(error || '');
    if (error) this.baseUrl.focus();
    return !error;
  }

  showConfig() {
    this.config.hidden = !this.enabled.checked;
    this.warning.hidden = !this.enabled.checked;
    this.showProvider();
  }

  showProvider() {
    this.key.value = this.keys[this.provider.value] || '';
    this.baseUrlField.hidden = !this.isCustom;
    this.keyLabel.textContent = this.isCustom ? 'API key (if your server needs one)' : 'API key';
    this.loadModels();
  }

  setKeyVisible(visible) {
    this.key.type = visible ? 'text' : 'password';
    this.revealButton.textContent = visible ? 'Hide' : 'Show';
    this.revealButton.setAttribute('aria-label', visible ? 'Hide API key' : 'Show API key');
  }

  setStatus(message, kind = '') {
    this.status.textContent = message;
    this.status.className = `api-key-status${kind ? ` is-${kind}` : ''}`;
    this.key.setAttribute('aria-invalid', String(kind === 'invalid' && !this.isCustom));
  }

  showBaseUrlError(message) {
    this.baseUrlError.textContent = message;
    this.baseUrlError.hidden = !message;
    this.baseUrl.setAttribute('aria-invalid', String(Boolean(message)));
  }

  savedModel() {
    return this.saved.aiProvider === this.provider.value ? this.saved.aiModel || '' : '';
  }

  loadModelsSoon() {
    clearTimeout(this.typingTimer);
    this.requestId++; // an answer for the previous key or address is now out of date
    this.setStatus('');
    this.typingTimer = setTimeout(() => this.loadModels(), TYPING_DELAY_MS);
  }

  /** What is still needed before models can be requested, or ''. */
  missingInput() {
    if (this.isCustom) return normalizeBaseUrl(this.baseUrl.value).error || '';
    return this.key.value.trim().length < MIN_KEY_LENGTH ? 'Enter your API key to see its models.' : '';
  }

  async loadModels({ announceMissing = false } = {}) {
    clearTimeout(this.typingTimer);
    const requestId = ++this.requestId;
    this.testButton.disabled = false;
    if (!this.enabled.checked) return;

    const missing = this.missingInput();
    if (missing) {
      this.setStatus('');
      this.showModels([], this.isCustom ? 'Enter the base URL first' : 'Enter an API key first');
      if (announceMissing && this.isCustom) this.validate();
      else if (announceMissing) this.setStatus(missing, 'invalid');
      return;
    }

    this.setStatus('Loading models…', 'checking');
    this.showModels([], 'Loading models…');
    this.testButton.disabled = true;
    const result = await this.requestModels();
    if (requestId !== this.requestId) return; // the user changed something meanwhile
    this.testButton.disabled = false;
    this.showResult(result);
  }

  async requestModels() {
    try {
      return await chrome.runtime.sendMessage({
        type: 'LIST_MODELS',
        data: {
          aiProvider: this.provider.value,
          customBaseUrl: this.baseUrl.value,
          apiKey: this.key.value.trim()
        }
      });
    } catch (error) {
      return { success: false, error: error.message };
    }
  }

  showResult({ success, models = [], error } = {}) {
    if (success && models.length > 0) {
      this.showModels(models);
      this.setStatus(`Connected. ${pluralize(models.length, 'model')} available.`, 'valid');
      return;
    }
    const reason = success ? 'No usable models were returned.' : error || 'Could not load models.';
    this.showModels([], 'No models loaded');
    this.setStatus(this.isCustom ? `${reason} You can type the model name below.` : reason, 'invalid');
  }

  /**
   * Fill the model list. With no models, a custom server gets a text field and
   * other providers keep the saved model, so a failed request never loses it.
   */
  showModels(models, emptyLabel = '') {
    const saved = this.savedModel();
    const current = this.modelSelect.dataset.provider === this.provider.value ? this.modelSelect.value : '';
    const loading = emptyLabel === 'Loading models…';
    const typeName = this.isCustom && models.length === 0 && !loading;
    this.modelText.hidden = !typeName;
    this.modelSelect.hidden = typeName;

    const options = models.length > 0
      ? models
      : [{ value: current || saved, label: current || saved || emptyLabel }];
    this.modelSelect.replaceChildren(...options.map(({ value, label }) => new Option(label, value)));
    this.modelSelect.disabled = models.length === 0;
    this.modelSelect.dataset.provider = this.provider.value;
    const keep = [current, saved].find(model => model && options.some(o => o.value === model));
    this.modelSelect.value = keep ?? options[0].value;
  }
}
