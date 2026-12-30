/**
 * script-view.js: asks for a script and shows, copies or downloads it.
 */
import { strToU8, zipSync } from 'fflate';
import { getProviderName, isAIReady } from '../utils/ai-providers.js';
import { byId, download, escapeHtml, icon, request } from './dom.js';
import { confirmDialog, showToast } from './feedback.js';
import { pluralize } from './ui-logic.js';

const FALLBACK_REASONS = {
  steps_missing: 'The AI changed or left out recorded steps',
  steps_added: 'The AI added or repeated steps',
  syntax_error: 'The AI script had a syntax error',
  api_error: 'The AI request failed',
  empty_response: 'The AI returned nothing',
  not_configured: 'AI needs a key and a model'
};

/** Everything the reader must know before running the script. */
export function getNotes({ stepCount, secrets, uploads, warnings, project }) {
  const pages = project.filter(({ path }) => /(^|\/)pages\/\w+Page\.\w+$|pages\/\w+_page\.py$/.test(path)).length;
  return [
    { kind: 'pass', text: `${pluralize(stepCount, 'step')} generated` },
    ...(secrets.length ? [{ kind: 'warn', text: `Set before running: ${secrets.join(', ')}` }] : []),
    ...(uploads.length ? [{ kind: 'warn', text: `Put in the test-files folder: ${uploads.join(', ')}` }] : []),
    ...(pages ? [{ kind: 'warn', text: `Uses ${pluralize(pages, 'page object')}, included in the project download` }] : []),
    ...warnings.map(text => ({ kind: 'warn', text }))
  ];
}

export class ScriptView {
  constructor() {
    this.result = null;
    this.modal = byId('scriptModal');
    this.loading = byId('loadingModal');
    this.content = byId('scriptContent');
    byId('closeScriptBtn').addEventListener('click', () => this.modal.close());
    byId('copyScriptBtn').addEventListener('click', () => this.copy());
    byId('downloadScriptBtn').addEventListener('click', () => this.downloadScript());
    byId('downloadProjectBtn').addEventListener('click', () => this.downloadProject());
    byId('stopGenerationBtn').addEventListener('click', () => this.stop());
    this.modal.addEventListener('click', ({ target }) => { if (target === this.modal) this.modal.close(); });
    this.loading.addEventListener('cancel', (event) => { event.preventDefault(); this.stop(); }); // Esc means Stop
  }

  confirmAI(settings) {
    const provider = getProviderName(settings);
    const removed = settings.sendTypedValues ? 'including the values you typed' : 'without the values you typed';
    return confirmDialog({
      title: `Send the script to ${provider}?`,
      message: `The generated script, ${removed},${settings.includeScreenshots ? ' and page screenshots' : ''} will be sent to ${provider} to improve its wording. It contains page addresses and text from the page. API charges may apply.`,
      confirmLabel: 'Send and generate'
    });
  }

  async generate(data, settings) {
    if (isAIReady(settings) && !await this.confirmAI(settings)) return;
    const run = this.run = Symbol('generation');
    byId('loadingMessage').textContent = settings.enableAI ? `Generating script with ${getProviderName(settings)}` : 'Generating script';
    this.loading.showModal();
    try {
      const result = await request('GENERATE_SCRIPT', data);
      if (this.run !== run) return; // stopped meanwhile
      this.loading.close();
      this.show(result, settings);
    } catch (error) {
      if (this.run !== run) return;
      this.loading.close();
      showToast(`Could not generate the script. ${error.message}`, 'error');
    }
  }

  stop() {
    this.run = null;
    request('CANCEL_GENERATION').catch(() => {});
    this.loading.close();
    showToast('Generation stopped', 'info');
  }

  show(result, settings) {
    this.result = result;
    const usedTemplate = settings.enableAI && !result.aiUsed;
    byId('aiFallbackNotice').hidden = !usedTemplate;
    if (usedTemplate) {
      const detail = result.fallbackDetail ? ` (${result.fallbackDetail})` : '';
      byId('aiFallbackMessage').textContent = `${FALLBACK_REASONS[result.fallbackReason] || 'AI generation failed'}${detail}. This is the script as recorded.`;
    }
    byId('scriptNotes').innerHTML = getNotes(result).map(({ kind, text }) =>
      `<div class="validation-row validation-${kind}">${icon(kind === 'pass' ? 'check' : 'info')}<span>${escapeHtml(text)}</span></div>`).join('');
    this.content.textContent = result.script;
    this.content.className = `language-${result.language}`;
    this.content.parentElement.className = `script-content line-numbers language-${result.language}`;
    this.modal.showModal(); // before highlighting: line numbers are measured on screen
    window.Prism?.highlightElement(this.content);
  }

  async copy() {
    try {
      await navigator.clipboard.writeText(this.result.script);
    } catch {
      // The in-page panel may not have clipboard access.
      const area = Object.assign(document.createElement('textarea'), { value: this.result.script });
      this.modal.append(area); // the rest of the page is inert while the dialog is open
      area.select();
      const copied = document.execCommand('copy');
      area.remove();
      if (!copied) { showToast('Could not copy. Use Download instead.', 'error'); return; }
    }
    showToast('Script copied', 'success');
  }

  downloadScript() {
    download(this.result.script, this.result.fileName);
    showToast('Script downloaded', 'success');
  }

  downloadProject() {
    const files = Object.fromEntries(this.result.project.map(({ path, code }) => [`recorded-test/${path}`, strToU8(code)]));
    download(zipSync(files), 'recorded-test.zip', 'application/zip');
    showToast('Project downloaded. Its README explains how to run it.', 'success');
  }
}
