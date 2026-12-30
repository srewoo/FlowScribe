import flows from '../fixtures/recorded-flows.json';
import { isBalanced, missingStatements, syntaxProblem } from '../../src/ai/script-check.js';
import { buildSteps, emitScript, LANGUAGES, resolveLanguage } from '../../src/generators/index.js';
import { buildProject } from '../../src/generators/project.js';

const VARIANTS = Object.entries(LANGUAGES).flatMap(([framework, languages]) => Object.keys(languages).map(language => [framework, language]));
const PLAIN = { framework: 'playwright', language: 'typescript' };

describe.each(VARIANTS)('%s in %s', (framework, language) => {
  const options = { framework, language, title: 'Recorded flow' };

  it.each([['controls', false], ['controls', true], ['tabs', false], ['tabs', true]])('%s flow, page objects %s: valid code with every step', (name, pageObjects) => {
    const flow = buildSteps(flows[name].actions, flows[name]);
    const script = emitScript(flow, { ...options, pageObjects });
    [script, ...script.pages].forEach(({ code }) => expect(syntaxProblem(code, language)).toBeNull());
    expect(missingStatements(script.code, script)).toEqual([]);
    flow.steps.filter(step => step.kind !== 'goto' && step.kind !== 'expectUrl')
      .forEach(step => expect(script.code).toContain(step.title));
    expect(script.code).not.toContain('MASKED');
    if (pageObjects) expect(script.pages.length).toBeGreaterThan(0);
  });

  it('text from the page cannot break out of its string or comment', () => {
    const nasty = `a"b'c\\d\`\${x} */ #{y}\n); evil(); //\u2028 evil()`;
    const target = { kind: 'text', tag: 'input', name: nasty, field: 'f', shadow: [], locators: [{ by: 'placeholder', value: nasty }, { by: 'css', value: 'input' }] };
    const base = { tabId: 1, url: 'https://x.dev/', timestamp: 0, frame: [] };
    const flow = buildSteps([
      { ...base, id: '1', type: 'navigation' }, { ...base, id: '2', type: 'input', target, value: nasty },
      { ...base, id: '3', type: 'click', target: { ...target, kind: 'other', role: 'button', locators: [{ by: 'role', role: 'button', name: nasty }, { by: 'text', tag: 'button', value: nasty }, { by: 'css', value: 'button' }] } },
      { ...base, id: '4', type: 'expectText', value: nasty }
    ]);
    const { code } = emitScript(flow, { ...options, title: nasty });
    expect(syntaxProblem(code, language)).toBeNull();
    expect(code.split('\n').some(line => /^\s*(\); )?evil/.test(line))).toBe(false);
  });

  it('the project has what is needed to run, and no secret', () => {
    const flow = buildSteps(flows.controls.actions, flows.controls);
    const script = emitScript(flow, options);
    const project = buildProject({ framework, language, title: 'Recorded flow', script, secrets: flow.secrets, uploads: flow.files });
    const paths = project.map(({ path }) => path);
    expect(paths).toEqual(expect.arrayContaining(['README.md', '.gitignore', { python: 'requirements.txt', java: 'pom.xml' }[language] || 'package.json']));
    expect(new Set(paths).size).toBe(paths.length);
    expect(project.find(({ path }) => path === 'README.md').code).toContain('TEST_PASSWORD');
    expect(JSON.stringify(project)).not.toContain('s3cret');
  });
});

it('an unknown language falls back to the first; an unknown framework is an error', () => {
  expect(resolveLanguage('selenium', 'csharp')).toBe('python');
  expect(resolveLanguage('selenium', 'constructor')).toBe('python');
  expect(() => resolveLanguage('testcafe')).toThrow('Unknown framework');
});

it('a locator chosen by the user is the one used', () => {
  const locators = [{ by: 'role', role: 'button', name: 'Buy' }, { by: 'css', value: '#buy' }];
  const action = (list) => ({ id: '2', type: 'click', timestamp: 1, tabId: 1, url: 'https://x.dev/', target: { kind: 'other', tag: 'button', name: 'Buy', field: '', shadow: [], locators: list } });
  const code = (list) => emitScript(buildSteps([{ id: '1', type: 'navigation', timestamp: 0, tabId: 1, url: 'https://x.dev/' }, action(list)]), PLAIN).code;
  expect(code(locators)).toContain("getByRole('button', { name: 'Buy', exact: true })");
  expect(code([...locators].reverse())).toContain("locator('#buy')");
});

it('Playwright page objects are declared once, as soon as their page exists', () => {
  const { body } = emitScript(buildSteps(flows.tabs.actions, flows.tabs), { ...PLAIN, pageObjects: true });
  const lines = body.map(line => line.trim());
  const declarations = lines.filter(line => /= new \w+\(page\d*\);/.test(line));
  expect(declarations.length).toBeGreaterThan(1);
  expect(new Set(declarations).size).toBe(declarations.length);
  declarations.forEach(line => {
    const page = line.match(/\((page\d*)\)/)[1];
    let previous = lines.indexOf(line) - 1;
    while (declarations.includes(lines[previous])) previous--;
    expect(lines[previous]).toEqual(page === 'page' ? undefined : expect.stringMatching(`^const ${page} = await `));
  });
});

it('bracket check knows strings, comments and patterns', () => {
  expect(isBalanced("const a = /[)}]\\//; // )", 'typescript')).toBe(true);
  expect(isBalanced('f("a)") # )', 'python')).toBe(true);
  expect(isBalanced('f(1', 'java')).toBe(false);
  expect(isBalanced('f("open)', 'java')).toBe(false);
});
