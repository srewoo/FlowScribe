/**
 * action-list.js: the recorded steps, with switches, type filters and edits.
 */
import { describeAction } from './action-text.js';
import { byId, escapeHtml, icon } from './dom.js';
import { confirmDialog, showToast } from './feedback.js';
import { StepEditor } from './step-editor.js';
import { pluralize, restoreAt } from './ui-logic.js';

const PAUSE_MS = 2000;
const RESULT_ICONS = { passed: 'check', failed: 'error', skipped: 'warn' };
const RESULT_LABELS = { passed: 'Passed', failed: 'Failed', skipped: 'Skipped', running: 'Running' };

export class ActionList {
  /**
   * @param {object} panel `actions`, `isRecording`, `sessionId`, `syncBeforeEdit()`
   *   and `commitActions(actions)`, owned by the panel
   */
  constructor(panel) {
    this.panel = panel;
    this.disabledIds = new Set();
    this.hiddenTypes = new Set();
    this.results = new Map(); // action id -> replay result
    this.list = byId('actionsList');
    this.filterBar = byId('actionsFilterBar');
    this.body = byId('actionsBody');
    this.toggle = byId('toggleActionsBtn');
    this.editor = new StepEditor((actions, message) => {
      this.commit(actions);
      showToast(message, 'success');
    });
    this.toggle.addEventListener('click', () => this.toggleBody());
    byId('clearActionsBtn').addEventListener('click', () => this.clear());
    byId('addStepBtn').addEventListener('click', () => this.edit(null));
  }

  reset() {
    this.disabledIds.clear();
    this.hiddenTypes.clear();
    this.results.clear();
  }

  /** Ids survive deletes and moves; list positions do not. */
  ensureIds() {
    this.panel.actions.forEach(action => { action.id ??= crypto.randomUUID(); });
  }

  get enabled() {
    this.ensureIds();
    return this.panel.actions.filter(({ id, type }) => !this.disabledIds.has(id) && !this.hiddenTypes.has(type));
  }

  commit(actions) {
    this.results.clear();
    this.panel.commitActions(actions);
  }

  render() {
    this.ensureIds();
    const { actions, isRecording } = this.panel;
    const isEmpty = actions.length === 0;
    [this.list, byId('actionsToolbar'), this.filterBar, byId('addStepBtn')].forEach(element => { element.hidden = isEmpty; });
    const empty = byId('actionsEmpty');
    empty.hidden = !isEmpty;
    empty.textContent = isRecording
      ? 'Nothing captured yet. Click, type or navigate in the page and each step appears here.'
      : 'Start recording, then go through the flow you want to test. Each step appears here.';
    this.renderCount();
    if (isEmpty) return;
    this.renderFilters();
    this.renderItems();
  }

  renderCount() {
    const { length } = this.enabled;
    const total = this.panel.actions.length;
    byId('actionListCount').textContent = length < total ? `${length} of ${total}` : `${total}`;
  }

  renderFilters() {
    const counts = {};
    this.panel.actions.forEach(({ type }) => { counts[type] = (counts[type] || 0) + 1; });
    const focusedType = document.activeElement?.dataset?.actionType;
    this.filterBar.hidden = Object.keys(counts).length < 2; // filtering a single type would only empty the list
    this.filterBar.replaceChildren(...Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([type, count]) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'btn filter-chip';
      chip.dataset.actionType = type;
      chip.setAttribute('aria-pressed', String(!this.hiddenTypes.has(type)));
      chip.innerHTML = `${escapeHtml(type)} <span class="count">${count}</span>`;
      chip.addEventListener('click', () => {
        if (!this.hiddenTypes.delete(type)) this.hiddenTypes.add(type);
        this.render();
      });
      return chip;
    }));
    if (focusedType) [...this.filterBar.children].find(chip => chip.dataset.actionType === focusedType)?.focus();
  }

  renderItems() {
    const rows = [];
    let group = 1;
    this.panel.actions.forEach((action, index) => {
      const pause = action.timestamp - this.panel.actions[index - 1]?.timestamp;
      if (pause > PAUSE_MS) {
        const row = document.createElement('li');
        row.className = 'action-group';
        row.innerHTML = `<span>Group ${++group}</span><span>${(pause / 1000).toFixed(1)}s pause</span>`;
        rows.push(row);
      }
      rows.push(this.createRow(action, index));
    });
    this.list.replaceChildren(...rows);
    this.results.forEach((result, id) => this.showResult(id, result));
  }

  createRow(action, index) {
    const row = document.createElement('li');
    const isDisabled = this.disabledIds.has(action.id);
    row.className = isDisabled ? 'action-disabled' : '';
    row.hidden = this.hiddenTypes.has(action.type);
    row.dataset.id = action.id;
    const description = escapeHtml(describeAction(action));
    row.innerHTML = `
      <label class="action-toggle">
        <input type="checkbox" class="action-checkbox" ${isDisabled ? '' : 'checked'}>
        <span class="action-number">${index + 1}</span>
        <span class="action-description truncate" title="${description}">${description}</span>
      </label>
      <span class="action-result" hidden></span>
      <button type="button" class="btn btn-icon edit-action" title="Edit" aria-label="Edit step ${index + 1}">${icon('edit')}</button>
      <button type="button" class="btn btn-icon delete-action" title="Delete" aria-label="Delete step ${index + 1}">${icon('trash')}</button>
      <p class="action-reason" hidden></p>`;
    row.querySelector('.action-checkbox').addEventListener('change', ({ target }) => {
      if (target.checked) this.disabledIds.delete(action.id); else this.disabledIds.add(action.id);
      row.classList.toggle('action-disabled', !target.checked);
      this.renderCount();
    });
    row.querySelector('.edit-action').addEventListener('click', () => this.edit(action.id));
    row.querySelector('.delete-action').addEventListener('click', () => this.remove(action.id));
    return row;
  }

  async edit(id) {
    await this.panel.syncBeforeEdit();
    this.editor.open(this.panel.actions, this.panel.actions.find(action => action.id === id));
  }

  async remove(id) {
    await this.panel.syncBeforeEdit();
    const index = this.panel.actions.findIndex(action => action.id === id);
    if (index === -1) return;
    const removed = this.panel.actions[index];
    const { sessionId } = this.panel;
    this.commit(this.panel.actions.filter(action => action !== removed));
    showToast('Step deleted', 'info', {
      label: 'Undo',
      run: async () => {
        await this.panel.syncBeforeEdit();
        // A different recording may have been opened while the toast was up.
        if (this.panel.sessionId === sessionId) this.commit(restoreAt(this.panel.actions, removed, index));
      }
    });
  }

  async clear() {
    const confirmed = await confirmDialog({
      title: 'Clear all steps?',
      message: this.panel.isRecording
        ? `This removes ${pluralize(this.panel.actions.length, 'recorded step')} from the current recording. You cannot undo it.`
        : 'This empties the panel. The recording stays in History.',
      confirmLabel: 'Clear steps',
      danger: true
    });
    if (!confirmed) return;
    this.reset();
    this.panel.clearActions();
    showToast('All steps cleared', 'success');
  }

  toggleBody() {
    const expand = this.body.hidden;
    this.body.hidden = !expand;
    this.toggle.setAttribute('aria-expanded', String(expand));
    this.toggle.textContent = expand ? 'Collapse' : 'Expand';
  }

  // ----- Replay results -----

  setResult(id, result) {
    // One action can become two steps; a failure must stay visible.
    if (this.results.get(id)?.status === 'failed') return;
    this.results.set(id, result);
    this.showResult(id, result);
  }

  clearResults() {
    this.results.clear();
    this.render();
  }

  showResult(id, { status, reason = '' }) {
    const row = [...this.list.children].find(item => item.dataset.id === id);
    if (!row) return;
    const result = row.querySelector('.action-result');
    result.hidden = false;
    result.className = `action-result is-${status}`;
    result.title = reason || RESULT_LABELS[status];
    result.innerHTML = status === 'running' ? RESULT_LABELS.running : `${icon(RESULT_ICONS[status])}<span class="visually-hidden">${RESULT_LABELS[status]}</span>`;
    const message = row.querySelector('.action-reason');
    message.hidden = !reason;
    message.textContent = reason;
    message.classList.toggle('field-error', status === 'failed');
    message.classList.toggle('field-hint', status !== 'failed');
    if (status === 'running' || status === 'failed') row.scrollIntoView({ block: 'nearest' });
  }
}
