/**
 * step-editor.js: the dialog that changes a recorded step or adds one.
 */
import { applyEdit, describeAction, describeLocator, editableFields, placeAt } from './action-text.js';
import { byId, showFieldError } from './dom.js';

const VALUE_LABELS = { input: 'Text to type', expectText: 'Text that must be shown' };

export class StepEditor {
  /** @param {(actions: object[]) => void} onSave receives the whole new list */
  constructor(onSave) {
    this.onSave = onSave;
    this.dialog = byId('stepModal');
    this.form = byId('stepForm');
    this.type = byId('stepType');
    this.locator = byId('stepLocator');
    this.value = byId('stepValue');
    this.url = byId('stepUrl');
    this.key = byId('stepKey');
    this.checked = byId('stepChecked');
    this.position = byId('stepPosition');
    this.form.addEventListener('submit', (event) => { event.preventDefault(); this.save(); });
    byId('cancelStepBtn').addEventListener('click', () => this.dialog.close());
    this.type.addEventListener('change', () => this.startNew(this.type.value));
  }

  /** Change one action, or add a new one when `action` is missing. */
  open(actions, action = null) {
    this.actions = actions;
    this.isNew = !action;
    byId('stepModalTitle').textContent = this.isNew ? 'Add a step' : 'Edit step';
    byId('saveStepBtn').textContent = this.isNew ? 'Add step' : 'Save step';
    byId('stepTypeField').hidden = !this.isNew;
    const others = actions.filter(item => item !== action);
    this.position.replaceChildren(
      ...others.map((item, i) => new Option(`After ${i + 1}. ${describeAction(item)}`.slice(0, 90), i + 1))
    );
    if (!this.isNew && actions[0] === action) this.position.prepend(new Option('First', 0));
    this.position.value = this.isNew ? others.length : actions.indexOf(action);
    byId('stepPositionField').hidden = others.length === 0;

    if (this.isNew) { this.type.value = 'expectText'; this.startNew('expectText'); } else this.show(action);
    this.dialog.showModal();
  }

  startNew(type) {
    this.show({ id: crypto.randomUUID(), type, value: '', url: '', key: 'Enter' });
  }

  show(action) {
    this.action = action;
    const fields = editableFields(action);
    byId('stepSummary').hidden = this.isNew;
    byId('stepSummary').textContent = this.isNew ? '' : describeAction(action);
    byId('stepLocatorField').hidden = !fields.locator;
    byId('stepValueField').hidden = !fields.value;
    byId('stepUrlField').hidden = !fields.url;
    byId('stepKeyField').hidden = !fields.key;
    byId('stepCheckedField').hidden = !fields.checked;
    byId('stepSecretNote').hidden = !action.sensitive;
    byId('stepValueLabel').textContent = VALUE_LABELS[action.type] || 'Value';

    this.locator.replaceChildren(...(action.target?.locators || []).map((locator, i) => new Option(describeLocator(locator), i)));
    this.value.value = action.value ?? '';
    this.url.value = action.url ?? '';
    this.checked.value = String(action.checked ?? true);
    if (fields.key && ![...this.key.options].some(option => option.value === action.key)) this.key.append(new Option(action.key, action.key));
    this.key.value = action.key ?? 'Enter';
    showFieldError(this.value, '');
    showFieldError(this.url, '');
  }

  isValid(fields) {
    const needsText = this.action.type === 'expectText' && !this.value.value.trim();
    showFieldError(this.value, needsText ? 'Enter the text you expect to see.' : '');
    const badUrl = fields.url && !/^https?:\/\/[^/\s]+/.test(this.url.value.trim());
    showFieldError(this.url, badUrl ? 'Enter a full address that starts with http:// or https://.' : '');
    if (needsText) this.value.focus();
    if (badUrl) this.url.focus();
    return !needsText && !badUrl;
  }

  save() {
    const fields = editableFields(this.action);
    if (!this.isValid(fields)) return;
    const edited = applyEdit(this.action, {
      locatorIndex: fields.locator ? Number(this.locator.value) : 0,
      ...(fields.value && { value: this.action.type === 'expectText' ? this.value.value.trim() : this.value.value }),
      ...(fields.url && { url: this.url.value.trim() }),
      ...(fields.key && { key: this.key.value }),
      ...(fields.checked && { checked: this.checked.value === 'true' })
    });
    const position = Number(this.position.value || 0);
    this.dialog.close();
    this.onSave(placeAt(this.actions, edited, position), this.isNew ? 'Step added' : 'Step saved');
  }
}
