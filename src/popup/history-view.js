/**
 * history-view.js: past recordings, kept in this browser.
 */
import { formatUrl } from './action-text.js';
import { byId, escapeHtml, icon } from './dom.js';
import { confirmDialog, showToast } from './feedback.js';
import { pluralize, restoreAt } from './ui-logic.js';

const PREVIEW_COUNT = 20;

export class HistoryView {
  /** @param {(session: object) => void} onOpen */
  constructor(onOpen) {
    this.onOpen = onOpen;
    this.sessions = [];
    this.showAll = false;
    this.list = byId('historyList');
    byId('clearHistoryBtn').addEventListener('click', () => this.clear());
    byId('showAllHistoryBtn').addEventListener('click', () => { this.showAll = true; this.render(); });
  }

  async load() {
    const { recordingHistory } = await chrome.storage.local.get('recordingHistory');
    this.sessions = recordingHistory || [];
    this.render();
  }

  async commit() {
    this.render();
    try {
      await chrome.storage.local.set({ recordingHistory: this.sessions });
    } catch (error) {
      showToast(`Could not save your history. ${error.message}`, 'error');
    }
  }

  /** Keep a saved recording in step with edits made in the panel. */
  async updateActions(id, actions) {
    await this.load();
    const session = this.sessions.find(item => item.id === id);
    if (!session) return;
    Object.assign(session, { actions, actionCount: actions.length });
    await this.commit();
  }

  render() {
    const total = this.sessions.length;
    const visible = this.showAll ? this.sessions : this.sessions.slice(0, PREVIEW_COUNT);
    byId('historyCount').textContent = total;
    this.list.hidden = total === 0;
    byId('clearHistoryBtn').hidden = total === 0;
    byId('historyEmpty').hidden = total > 0;
    byId('showAllHistoryBtn').hidden = visible.length === total;
    byId('showAllHistoryBtn').textContent = `Show all ${total} recordings`;
    this.list.innerHTML = visible.map(session => this.rowHtml(session)).join('');
    this.list.querySelectorAll('.history-open').forEach(button => {
      button.addEventListener('click', () => this.onOpen(this.sessions.find(({ id }) => id === button.dataset.id)));
    });
    this.list.querySelectorAll('.delete-session').forEach(button => button.addEventListener('click', () => this.remove(button.dataset.id)));
  }

  rowHtml(session) {
    const when = new Date(session.timestamp || session.startTime).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
    const id = escapeHtml(session.id);
    const url = escapeHtml(formatUrl(session.url));
    return `
      <li>
        <button type="button" class="history-open" data-id="${id}">
          <span class="history-info">
            <span class="history-url truncate" title="${escapeHtml(session.url)}">${url}</span>
            <span class="history-meta">${escapeHtml(when)}, ${pluralize(session.actions?.length || 0, 'step')}</span>
          </span>
          <span class="history-cta">Open</span>
        </button>
        <button type="button" class="btn btn-icon delete-session" data-id="${id}" title="Delete" aria-label="Delete recording of ${url}">${icon('trash')}</button>
      </li>`;
  }

  async remove(id) {
    const index = this.sessions.findIndex(session => session.id === id);
    if (index === -1) return;
    const [removed] = this.sessions.splice(index, 1);
    await this.commit();
    showToast('Recording deleted', 'info', {
      label: 'Undo',
      run: () => { this.sessions = restoreAt(this.sessions, removed, index); return this.commit(); }
    });
  }

  async clear() {
    const confirmed = await confirmDialog({
      title: 'Clear all history?',
      message: `This deletes ${pluralize(this.sessions.length, 'recording')}. You cannot undo it.`,
      confirmLabel: 'Clear history',
      danger: true
    });
    if (!confirmed) return;
    this.sessions = [];
    this.showAll = false;
    await this.commit();
    showToast('History cleared', 'success');
  }
}
