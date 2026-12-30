/**
 * run.mjs: records the test site with the built extension, generates every
 * framework's project and runs each one unedited. Scripts must pass on the
 * working site and fail on a broken one.
 *
 *   npm run build && npm run test:e2e [-- playwright cypress ...]
 *
 * Selenium needs Java with Maven, and Python with selenium installed; set
 * SELENIUM_PYTHON to that Python.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startApp } from './app.mjs';
import { openBrowser, recordFlows } from './record.mjs';

const REPO = path.resolve(import.meta.dirname, '../..');
const PASSWORD = 's3cret!"\'';
const PARALLEL = 4;
const bin = (name) => path.join(REPO, 'node_modules/.bin', name);

const TYPE_CHECK = [bin('tsc'), '--noEmit', '--strict', '--skipLibCheck', '--target', 'es2022', '--module', 'esnext', '--moduleResolution', 'bundler'];

/** `variant` marks a second language of the same generator; it gets the page-object flow only. */
const TARGETS = [
  { framework: 'playwright', language: 'typescript', check: [...TYPE_CHECK, '--types', 'node', 'tests/recorded.spec.ts'], command: [bin('playwright'), 'test', '--reporter=line'] },
  { framework: 'playwright', language: 'javascript', variant: true, command: [bin('playwright'), 'test', '--reporter=line'] },
  { framework: 'cypress', language: 'javascript', command: [bin('cypress'), 'run', '--quiet'] },
  { framework: 'cypress', language: 'typescript', variant: true, check: [bin('tsc'), '-p', '.', '--skipLibCheck'], command: [bin('cypress'), 'run', '--quiet'] },
  { framework: 'puppeteer', language: 'javascript', command: ['node', '--test', 'tests/recorded.test.js'] },
  { framework: 'selenium', language: 'python', command: [process.env.SELENIUM_PYTHON || 'python3', '-m', 'unittest', 'tests/test_recorded.py'] },
  { framework: 'selenium', language: 'java', command: ['mvn', '-q', '-B', 'test'] }
];

/** One of every check the panel offers, true at the end of the controls flow. */
const check = (type, selectorType, selector, value = null, comparison = 'equals', attributeName = null) => ({ type, selectorType, selector, value, comparison, attributeName });
const CHECKS = [
  check('text', 'css', '#result', 'Everything saved'), check('text', 'css', '#found', 'red', 'contains'),
  check('text', 'xpath', '//h1', 'Dash', 'startsWith'), check('text', 'css', '#zone', 'pped', 'endsWith'),
  check('text', 'css', '#result', '^Every\\w+ saved$', 'matches'), check('visible', 'text', 'Gamma'), check('visible', 'role', 'heading'),
  check('hidden', 'css', '#missing'), check('enabled', 'css', '#finish'), check('disabled', 'testid', 'archive'),
  check('value', 'css', '[name=search]', 'red shoes'), check('attribute', 'css', 'a[target=_blank]', '/details/', 'startsWith', 'href'), check('count', 'css', 'tr', '3')
];
const WRONG_CHECK = [check('text', 'css', '#result', 'Everything lost')];

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'flowscribe-e2e-'));
const upload = path.join(root, 'report.txt');
fs.writeFileSync(upload, 'quarterly report');

/** Cypress has one tab, so its flow ends in the page the link opened. */
const forFramework = (flow, framework) => {
  if (framework !== 'cypress') return flow;
  const second = flow.actions.findIndex(action => action.tabId !== flow.actions[0].tabId);
  const end = second === -1 ? -1 : flow.actions.findIndex((action, i) => i > second && action.tabId === flow.actions[0].tabId);
  return end === -1 ? flow : { ...flow, actions: flow.actions.slice(0, end) };
};

function write({ name, project, from, to }) {
  const dir = path.join(root, name);
  for (const { path: file, code } of project) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), code.replaceAll(from, to));
  }
  fs.mkdirSync(path.join(dir, 'test-files'), { recursive: true });
  fs.copyFileSync(upload, path.join(dir, 'test-files/report.txt'));
  fs.symlinkSync(path.join(REPO, 'node_modules'), path.join(dir, 'node_modules'));
  return dir;
}

function execute(command, cwd) {
  return new Promise(resolve => {
    let output = '';
    const child = spawn(command[0], command.slice(1), {
      cwd, env: { ...process.env, HEADLESS: '1', TEST_PASSWORD: PASSWORD, CYPRESS_TEST_PASSWORD: PASSWORD }
    });
    child.stdout.on('data', data => { output += data; });
    child.stderr.on('data', data => { output += data; });
    child.on('error', error => resolve({ ok: false, output: error.message, missing: true }));
    child.on('close', code => resolve({ ok: code === 0, output }));
  });
}

async function plan(send, flows, targets, sites) {
  const jobs = [];
  const runs = [['controls', true, ''], ['controls', false, ''], ['tabs', false, ''], ['controls', false, 'login'], ['controls', false, 'finish'], ['controls', false, '', 'wrong-check']];
  for (const { framework, language, command, check: typeCheck, variant } of targets) {
    for (const [flowName, pageObjects, broken, wrong] of variant ? runs.slice(0, 1) : runs) {
      await send({ type: 'UPDATE_SETTINGS', settings: { enableAI: false, enablePOMGeneration: pageObjects } });
      const { project } = await send({ type: 'GENERATE_SCRIPT', framework, language, title: `${flowName} flow`, assertions: wrong ? WRONG_CHECK : flowName === 'controls' ? CHECKS : [], ...forFramework(flows[flowName], framework) });
      const name = [framework, language, flowName, pageObjects ? 'pages' : '', broken && `broken-${broken}`, wrong].filter(Boolean).join('-');
      jobs.push({ name, command, mustFail: Boolean(broken || wrong), check: broken ? null : typeCheck, dir: write({ name, project, from: sites[''], to: sites[broken] }) });
    }
  }
  return jobs;
}

async function runAll(jobs) {
  const queue = [...jobs];
  let bad = 0;
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const started = Date.now();
      const types = job.check ? await execute(job.check, job.dir) : { ok: true };
      const { ok, output, missing } = types.ok ? await execute(job.command, job.dir) : types;
      const asExpected = !missing && (job.mustFail ? !ok : ok);
      if (!asExpected) bad++;
      console.log(`${asExpected ? 'ok  ' : 'BAD '} ${job.name} (${((Date.now() - started) / 1000).toFixed(0)}s)${job.mustFail ? ' fails as it should' : ''}`);
      if (!asExpected) console.log(output.split('\n').slice(-45).join('\n'));
      fs.writeFileSync(path.join(job.dir, 'output.txt'), output);
    }
  }));
  return bad;
}

const wanted = process.argv.slice(2);
const apps = {};
for (const broken of ['', 'login', 'finish']) apps[broken] = await startApp(() => broken);
const sites = Object.fromEntries(Object.entries(apps).map(([key, { url }]) => [key, url]));
const context = await openBrowser();
let bad = 1;
try {
  const flows = await recordFlows(context, sites[''], upload);
  const targets = TARGETS.filter(t => wanted.length === 0 || wanted.includes(t.framework) || wanted.includes(t.language));
  const jobs = await plan(context.send, flows, targets, sites);
  await context.browser.close();
  console.log(`Projects are in ${root}`);
  bad = await runAll(jobs);
  console.log(bad ? `${bad} of ${jobs.length} did not behave as expected` : `All ${jobs.length} behaved as expected`);
} finally {
  await context.browser.close().catch(() => {});
  Object.values(apps).forEach(({ server }) => { server.closeAllConnections(); server.close(); });
}
process.exitCode = bad ? 1 : 0;
