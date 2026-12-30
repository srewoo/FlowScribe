/**
 * index.js: recorded actions in, runnable files out.
 */
import { buildSteps, describeStep } from './steps.js';
import { emitCypress } from './cypress.js';
import { emitPlaywright } from './playwright.js';
import { emitPuppeteer } from './puppeteer.js';
import { emitSeleniumJava } from './selenium-java.js';
import { emitSeleniumPython } from './selenium-python.js';

/** Languages each framework can be generated in; the first is the default. */
export const LANGUAGES = {
  playwright: { typescript: emitPlaywright, javascript: emitPlaywright },
  cypress: { javascript: emitCypress, typescript: emitCypress },
  puppeteer: { javascript: emitPuppeteer },
  selenium: { python: emitSeleniumPython, java: emitSeleniumJava }
};

export const LANGUAGE_NAMES = { typescript: 'TypeScript', javascript: 'JavaScript', python: 'Python', java: 'Java' };

export function resolveLanguage(framework, language) {
  const available = LANGUAGES[framework];
  if (!available) throw new Error(`Unknown framework: ${framework}`);
  return Object.hasOwn(available, language) ? language : Object.keys(available)[0];
}

/** @returns {{path, code, body, pages, warnings}} */
export function emitScript(flow, { framework, title, ...options }) {
  const language = resolveLanguage(framework, options.language);
  const name = String(title || '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Recorded flow';
  return { warnings: [], ...LANGUAGES[framework][language](flow, { ...options, language, title: name }) };
}

export { buildSteps, describeStep };
