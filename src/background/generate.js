/**
 * generate.js: one request from the panel to a finished script and project.
 */
import { polish } from '../ai/polish.js';
import { hideValues, restoreValues } from '../ai/private-values.js';
import { buildSteps, emitScript, resolveLanguage } from '../generators/index.js';
import { buildProject } from '../generators/project.js';
import { isAIReady } from '../utils/ai-providers.js';
import { AIClient } from './ai-client.js';
import Logger from '../utils/logger.js';

/** Things in the recording that make a script fail although every step is right. */
export function findRisks({ steps, secrets }) {
  const isRepeat = (step, last) => step.kind === 'click' && last?.kind === 'click' && step.page === last.page
    && JSON.stringify(step.target) === JSON.stringify(last.target);
  const repeated = [...new Set(steps.filter((step, i) => isRepeat(step, steps[i - 1])).map(step => step.title.replace(/^Click /, '')))];
  return [
    ...(repeated.length ? [`Clicked twice in a row: ${repeated.join(', ')}. A second click can undo the first; delete it if you did not mean it.`] : []),
    ...(secrets.length ? [] : ['No sign-in was recorded. If the first page needs one, start the recording on the sign-in page.'])
  ];
}

async function runAI(flow, options, settings, { abort, images }) {
  const { steps, values } = settings.sendTypedValues ? { steps: flow.steps, values: new Map() } : hideValues(flow.steps);
  const draft = emitScript({ ...flow, steps }, options);
  const { code, ...problem } = await polish(new AIClient(settings, abort), draft, { ...options, images });
  return code ? { code: restoreValues(code, values) } : problem;
}

/**
 * @param {{framework, language, actions, networkRequests, assertions, title}} request
 * @param {object} settings  @param {{abort?: AbortController, images?: string[]}} context
 */
export async function generate(request, settings, { abort = null, images = [] } = {}) {
  const { framework, assertions = [], networkRequests = [], title } = request;
  const language = resolveLanguage(framework, request.language);
  const flow = buildSteps(request.actions, { networkRequests });
  if (flow.steps.length === 0) throw new Error('There is nothing to turn into a script yet.');
  const options = {
    framework, language, assertions, title, pageObjects: settings.enablePOMGeneration, screenshots: settings.includeScreenshots
  };
  const script = emitScript(flow, options);

  let ai = {};
  if (settings.enableAI) {
    if (!isAIReady(settings)) ai = { reason: 'not_configured' };
    else {
      try {
        ai = await runAI(flow, options, settings, { abort, images });
      } catch (error) {
        if (abort?.signal.aborted) throw error;
        Logger.warn('AI request failed:', error.message);
        ai = { reason: 'api_error', detail: error.message };
      }
    }
  }
  if (ai.code) script.code = ai.code;

  return {
    script: script.code,
    fileName: script.path.split('/').pop(),
    language,
    stepCount: flow.steps.length,
    secrets: flow.secrets,
    uploads: flow.files,
    warnings: [...script.warnings, ...findRisks(flow)],
    aiUsed: Boolean(ai.code),
    fallbackReason: ai.reason,
    fallbackDetail: ai.detail,
    project: buildProject({ framework, language, title: title || 'Recorded flow', script, secrets: flow.secrets, uploads: flow.files })
  };
}
