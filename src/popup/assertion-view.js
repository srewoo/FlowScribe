/**
 * assertion-view.js: checks the user adds: pick an element, say what must be true.
 */
import { activeTab, byId, escapeHtml, icon, showFieldError } from './dom.js';
import { showToast } from './feedback.js';
import { pluralize, restoreAt, validateAssertion } from './ui-logic.js';

const PICK_VALID_MS = 30000;
const VERBS = { equals: 'equals', contains: 'contains', startsWith: 'starts with', endsWith: 'ends with', matches: 'matches' };
/** Types that need a value; visible, hidden, enabled and disabled do not. */
const VALUE_FIELDS = {
  text: { label: 'Expected text', inputMode: 'text' },
  value: { label: 'Expected value (leave empty to check for an empty field)', inputMode: 'text' },
  attribute: { label: 'Expected attribute value', inputMode: 'text' },
  count: { label: 'Expected number of elements', inputMode: 'numeric' }
};

export function describeAssertion({ type, value, attributeName, comparison }) {
  const verb = VERBS[comparison] || VERBS.equals;
  switch (type) {
    case 'text': return `Text ${verb} "${value ?? ''}"`;
    case 'value': return `Value ${verb} "${value ?? ''}"`;
    case 'attribute': return `${attributeName ?? 'Attribute'} ${verb} "${value ?? ''}"`;
    case 'count': return `Count is ${value ?? ''}`;
    default: return `Is ${type}`;
  }
}

export class AssertionView {
  /** @param {() => void} showTab opens the Assertions tab */
  constructor(showTab) {
    this.showTab = showTab;
    this.all = []; // every saved assertion; `items` are those of the open recording
    this.sessionId = null;
    this.type = 'visible';
    this.pickButton = byId('pickElementBtn');
    this.addButton = byId('addAssertionFormBtn');
    this.selectorType = byId('selectorType');
    this.selector = byId('elementSelector');
    this.value = byId('assertionValue');
    this.attribute = byId('attributeName');
    this.comparison = byId('comparisonType');
    this.typeInputs = document.querySelectorAll('input[name="assertionType"]');
    this.bindEvents();
  }

  get items() { return this.all.filter(item => (item.sessionId ?? null) === this.sessionId); }

  /** Show the assertions of this recording, or those added without one. */
  showFor(sessionId = null) {
    if (this.sessionId === sessionId) return;
    this.sessionId = sessionId;
    this.render();
  }

  /** Checks prepared just before a recording started belong to it. Older versions saved no owner, so those stay out. */
  adoptFor(sessionId) {
    this.all.forEach(item => { if (item.sessionId === null) item.sessionId = sessionId; });
    this.sessionId = sessionId;
    this.commit();
  }

  bindEvents() {
    this.pickButton.addEventListener('click', () => this.startPicker());
    byId('cancelPickerBtn').addEventListener('click', () => this.cancelPicker());
    this.typeInputs.forEach(input => input.addEventListener('change', () => this.selectType(input.value)));
    byId('assertionForm').addEventListener('submit', (event) => { event.preventDefault(); this.add(); });
    this.selector.addEventListener('input', () => this.updateEmphasis());
    byId('clearAssertionFormBtn').addEventListener('click', () => this.clearForm());
    chrome.runtime.onMessage.addListener((message) => { if (message.type === 'ELEMENT_PICKED') this.onPicked(message.data); });
  }

  async load() {
    const saved = await chrome.storage.local.get(['assertions', 'pickedElement', 'pickedElementTimestamp']);
    this.all = saved.assertions || [];
    this.render();
    // The panel may have been closed while the element was picked.
    if (saved.pickedElement && Date.now() - saved.pickedElementTimestamp < PICK_VALID_MS) {
      this.showTab();
      this.onPicked(saved.pickedElement);
    }
    await chrome.storage.local.remove(['pickedElement', 'pickedElementTimestamp']);
  }

  // ----- Picker -----

  setPicking(isPicking) {
    byId('pickerStatus').hidden = !isPicking;
    this.pickButton.hidden = isPicking;
  }

  async startPicker() {
    try {
      await chrome.tabs.sendMessage((await activeTab()).id, { type: 'START_ELEMENT_PICKER' }, { frameId: 0 });
      this.setPicking(true);
    } catch {
      showToast('Could not start the picker on this page. Reload the page and try again.', 'error');
    }
  }

  async cancelPicker() {
    this.setPicking(false);
    const tab = await activeTab().catch(() => null);
    if (tab) chrome.tabs.sendMessage(tab.id, { type: 'STOP_ELEMENT_PICKER' }, { frameId: 0 }).catch(() => {});
  }

  onPicked(element) {
    this.setPicking(false);
    if (!element) return;
    this.selectorType.value = element.testId ? 'testid' : 'css';
    this.selector.value = element.testId || element.cssSelector || '';
    if (this.type === 'text' && element.textContent) this.value.value = element.textContent.trim().slice(0, 100);
    if (this.type === 'value' && element.value) this.value.value = element.value;
    this.showErrors({});
    this.updateEmphasis();
    showToast('Element selected. Choose what to check.', 'success');
  }

  // ----- Form -----

  /** One primary action at a time: pick first, then add once there is a selector. */
  updateEmphasis() {
    const hasSelector = this.selector.value.trim() !== '';
    this.pickButton.classList.toggle('btn-primary', !hasSelector);
    this.addButton.classList.toggle('btn-primary', hasSelector);
  }

  selectType(type) {
    this.type = type;
    this.showErrors({});
    const field = VALUE_FIELDS[type];
    byId('assertionValueGroup').hidden = !field;
    byId('attributeNameGroup').hidden = type !== 'attribute';
    byId('comparisonGroup').hidden = !field || type === 'count';
    if (!field) return;
    byId('assertionValueLabel').textContent = field.label;
    this.value.inputMode = field.inputMode;
  }

  showErrors(errors) {
    const fields = { selector: this.selector, attributeName: this.attribute, value: this.value };
    Object.entries(fields).forEach(([name, input]) => showFieldError(input, errors[name]));
    fields[Object.keys(fields).find(name => errors[name])]?.focus();
  }

  add() {
    const assertion = {
      id: Date.now(),
      sessionId: this.sessionId,
      selectorType: this.selectorType.value,
      selector: this.selector.value.trim(),
      type: this.type,
      value: this.value.value.trim(),
      attributeName: this.attribute.value.trim(),
      comparison: this.comparison.value
    };
    const errors = validateAssertion(assertion);
    this.showErrors(errors);
    if (Object.keys(errors).length > 0) return;
    this.all.push(assertion);
    this.commit();
    this.clearForm();
    showToast('Assertion added', 'success');
  }

  clearForm() {
    [this.selector, this.value, this.attribute].forEach(input => { input.value = ''; });
    this.comparison.value = 'equals';
    this.showErrors({});
    this.updateEmphasis();
  }

  // ----- List -----

  remove(id) {
    const index = this.all.findIndex(item => item.id === id);
    if (index === -1) return;
    const [removed] = this.all.splice(index, 1);
    this.commit();
    showToast('Assertion deleted', 'info', {
      label: 'Undo',
      run: () => { this.all = restoreAt(this.all, removed, index); this.commit(); }
    });
  }

  commit() {
    chrome.storage.local.set({ assertions: this.all })
      .catch(error => showToast(`Could not save the assertion. ${error.message}`, 'error'));
    this.render();
  }

  render() {
    const list = byId('assertionsList');
    list.hidden = this.items.length === 0;
    byId('assertionsEmpty').hidden = this.items.length > 0;
    byId('assertionListCount').textContent = this.items.length;
    byId('assertionCount').textContent = pluralize(this.items.length, 'assertion');
    list.innerHTML = this.items.map(item => {
      const selector = escapeHtml(item.selector);
      const summary = escapeHtml(describeAssertion(item));
      return `
      <li>
        <div class="assertion-info">
          <span class="assertion-summary truncate" title="${summary}">${summary}</span>
          <code class="truncate" title="${selector}">${selector}</code>
        </div>
        <button type="button" class="btn btn-icon delete-assertion" data-id="${escapeHtml(item.id)}" title="Delete" aria-label="Delete assertion on ${selector}">${icon('trash')}</button>
      </li>`;
    }).join('');
    list.querySelectorAll('.delete-assertion').forEach(button => button.addEventListener('click', () => this.remove(Number(button.dataset.id))));
  }
}
