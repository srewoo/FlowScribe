/**
 * replay-view.js: runs the recorded steps in the active tab and shows how each went.
 */
import { buildSteps } from '../generators/steps.js';
import { activeTab, byId, request } from './dom.js';
import { showToast } from './feedback.js';
import { pluralize } from './ui-logic.js';

export class ReplayView {
  /** @param {object} panel  @param {import('./action-list.js').ActionList} list */
  constructor(panel, list) {
    this.panel = panel;
    this.list = list;
    this.isRunning = false;
    this.secrets = {}; // kept in memory until the panel closes
    this.button = byId('replayBtn');
    this.status = byId('replayStatus');
    this.dialog = byId('secretsModal');
    this.button.addEventListener('click', () => (this.isRunning ? request('STOP_REPLAY') : this.start()));
    byId('cancelSecretsBtn').addEventListener('click', () => this.dialog.close());
    chrome.runtime.onMessage.addListener((message) => {
      if (message.type === 'REPLAY_PROGRESS') this.onProgress(message);
      if (message.type === 'REPLAY_DONE') this.onDone(message);
    });
  }

  /** Values that were masked while recording; asked for once and never saved. */
  askForSecrets(names) {
    const form = byId('secretsForm');
    byId('secretsFields').replaceChildren(...names.map(name => {
      const field = document.createElement('div');
      field.className = 'field';
      const label = Object.assign(document.createElement('label'), { textContent: name, htmlFor: `secret-${name}` });
      const input = Object.assign(document.createElement('input'), {
        type: 'password', id: `secret-${name}`, name, className: 'input', required: true, autocomplete: 'off', value: this.secrets[name] || ''
      });
      field.append(label, input);
      return field;
    }));
    return new Promise(resolve => {
      let accepted = false;
      form.onsubmit = (event) => {
        event.preventDefault();
        names.forEach(name => { this.secrets[name] = form.elements[name].value; });
        accepted = true;
        this.dialog.close();
      };
      this.dialog.addEventListener('close', () => resolve(accepted), { once: true });
      this.dialog.showModal();
    });
  }

  async start() {
    const actions = this.list.enabled;
    const { networkRequests } = this.panel;
    const { steps, secrets } = buildSteps(actions, { networkRequests });
    if (steps.length === 0) { showToast('No steps are selected.', 'error'); return; }
    const missing = secrets.filter(name => !this.secrets[name]);
    if (missing.length && !await this.askForSecrets(missing)) return;
    try {
      const tab = await activeTab();
      // A docked panel would be lost when its own page reloads, so it replays in a new tab and comes back.
      this.returnTo = this.panel.isInPage ? tab.id : null;
      const target = this.returnTo ? await chrome.tabs.create({ url: tab.url }) : tab;
      this.list.clearResults();
      this.setRunning(true);
      this.status.textContent = 'Starting replay';
      await request('START_REPLAY', { actions, networkRequests, tabId: target.id, secrets: this.secrets });
    } catch (error) {
      this.setRunning(false);
      this.status.hidden = true;
      showToast(`Could not replay. ${error.message}`, 'error');
    }
  }

  setRunning(isRunning) {
    this.isRunning = isRunning;
    this.button.querySelector('.btn-label').textContent = isRunning ? 'Stop replay' : 'Replay';
    this.button.querySelector('use').setAttribute('href', isRunning ? '#i-stop' : '#i-play');
    if (isRunning) this.status.hidden = false;
  }

  onProgress({ index, total, id, title, status, reason }) {
    if (!this.isRunning) this.setRunning(true); // the panel was reopened during a replay
    this.status.textContent = `Step ${index + 1} of ${total}: ${title}`;
    this.list.setResult(id, { status, reason });
  }

  onDone({ passed, failed, skipped, total, stopped }) {
    this.setRunning(false);
    if (this.returnTo) chrome.tabs.update(this.returnTo, { active: true }).catch(() => {}); // it may be closed by now
    const skippedText = skipped ? `, ${skipped} skipped because files cannot be chosen during replay` : '';
    this.status.textContent = stopped ? `Replay stopped after ${pluralize(passed, 'step')}.`
      : failed ? `Replay failed at step ${passed + skipped + 1} of ${total}. The reason is shown on the step.`
        : `Replay passed: ${pluralize(passed, 'step')}${skippedText}.`;
    this.panel.updateButtons();
  }

  hideResults() {
    if (this.isRunning) return;
    this.status.hidden = true;
  }
}
