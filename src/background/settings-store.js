/**
 * settings-store.js: user settings, with AI keys encrypted at rest.
 */
import { DEFAULT_SETTINGS } from '../utils/default-settings.js';
import { KeyVault } from './key-vault.js';

const mapValues = async (object, fn) => Object.fromEntries(await Promise.all(
  Object.entries(object).filter(([, value]) => value).map(async ([key, value]) => [key, await fn(value)])
));

export class SettingsStore {
  constructor() {
    this.vault = new KeyVault();
    this.values = { ...DEFAULT_SETTINGS };
  }

  async load() {
    await this.vault.initCryptoKey();
    const { flowScribeSettings: saved } = await chrome.storage.local.get(['flowScribeSettings']);
    if (!saved) return;
    const { apiKey, ...rest } = saved;
    const keys = { ...rest.apiKeys };
    // Older versions shared one key; it belongs to the provider it was saved with.
    if (apiKey) keys[rest.aiProvider || 'openai'] ??= apiKey;
    this.values = { ...DEFAULT_SETTINGS, ...rest, apiKeys: await mapValues(keys, value => this.vault.decryptApiKey(value)) };
  }

  async update(changes) {
    this.values = { ...this.values, ...changes };
    const apiKeys = await mapValues(this.values.apiKeys || {}, value => this.vault.encryptApiKey(value));
    await chrome.storage.local.set({ flowScribeSettings: { ...this.values, apiKeys } });
    return this.values;
  }
}
