/**
 * framework-picker.js: which framework and language the script is written in.
 */
import { LANGUAGES, LANGUAGE_NAMES, resolveLanguage } from '../generators/index.js';
import { byId } from './dom.js';

export class FrameworkPicker {
  /** @param {import('./settings-view.js').SettingsView} settings */
  constructor(settings) {
    this.settings = settings;
    this.inputs = [...document.querySelectorAll('input[name="framework"]')];
    this.select = byId('language');
    this.inputs.forEach(input => input.addEventListener('change', () => settings.update({ selectedFramework: input.value })));
    this.select.addEventListener('change', () => {
      const { selectedFramework, languages } = settings.values;
      settings.update({ languages: { ...languages, [selectedFramework]: this.language } });
    });
  }

  get language() { return this.select.value; }

  show() {
    const { selectedFramework, languages } = this.settings.values;
    this.inputs.forEach(input => { input.checked = input.value === selectedFramework; });
    const available = Object.keys(LANGUAGES[selectedFramework]);
    this.select.replaceChildren(...available.map(name => new Option(LANGUAGE_NAMES[name], name)));
    this.select.value = resolveLanguage(selectedFramework, languages?.[selectedFramework]);
    this.select.disabled = available.length === 1;
  }
}
