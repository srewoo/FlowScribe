import flows from '../fixtures/recorded-flows.json';
import { hideValues, restoreValues } from '../../src/ai/private-values.js';
import { addedStatements, missingStatements, stripCodeFences, syntaxProblem } from '../../src/ai/script-check.js';
import { buildSteps, emitScript } from '../../src/generators/index.js';

const flow = buildSteps(flows.controls.actions, flows.controls);
const options = { framework: 'puppeteer', language: 'javascript', title: 'Flow' };

describe('private values', () => {
  const { steps, values } = hideValues(flow.steps);
  const hidden = emitScript({ ...flow, steps }, options).code;

  it('hides what was typed and puts it back', () => {
    ['ana@example.com', 'red shoes', 'New "name"', '你好'].forEach(text => expect(hidden).not.toContain(text));
    const restored = restoreValues(hidden, values);
    expect(syntaxProblem(restored, 'javascript')).toBeNull();
    expect(restored).toContain('ana@example.com');
    expect(restored).not.toMatch(/PRIVATE_VALUE_/);
  });

  it('hides address parameters and expected text', () => {
    const result = hideValues([{ kind: 'goto', url: 'https://x.dev/a?token=abc#b' }, { kind: 'expectText', value: 'Hello Ana' }]);
    expect(JSON.stringify(result.steps)).not.toMatch(/abc|Ana/);
    expect(result.steps[0].url).toMatch(/^https:\/\/x\.dev\/a\?PRIVATE_VALUE_1_$/);
  });

  it('ten or more values do not overwrite each other', () => {
    const many = hideValues(Array.from({ length: 12 }, (_, i) => ({ kind: 'fill', value: `v${i}`, target: { tag: 'input' } })));
    expect(restoreValues(many.steps.map(step => step.value).join(), many.values)).toBe(Array.from({ length: 12 }, (_, i) => `v${i}`).join());
  });
});

describe('missingStatements', () => {
  const draft = emitScript(flow, options);
  const lines = draft.code.split('\n');

  it('accepts new comments, spacing and quote style', () => {
    expect(missingStatements(draft.code.replace(/^(\s*)\/\/.*$/gm, '$1// Buyer signs in').replace(/^ {2}/gm, '\t'), draft)).toEqual([]);
  });

  it('notices every statement that is dropped or commented out', () => {
    const statements = draft.body.filter(line => /\bawait\b/.test(line));
    expect(statements.length).toBeGreaterThan(20);
    statements.forEach(statement => {
      const at = lines.indexOf(statement);
      expect(at).toBeGreaterThan(-1);
      expect(missingStatements(lines.filter((_, i) => i !== at).join('\n'), draft)).not.toEqual([]);
      expect(missingStatements(lines.map((line, i) => (i === at ? `// ${line}` : line)).join('\n'), draft)).not.toEqual([]);
    });
  });

  it('notices steps in the wrong order', () => {
    const swapped = { code: 'a();\nb();', body: ['a();', 'b();'] };
    expect(missingStatements('b();\na();', swapped)).toEqual(['b();']);
  });
});

describe('addedStatements', () => {
  const draft = emitScript(flow, options);
  const click = draft.body.find(line => /click/.test(line));
  it('notices a repeated step and a new one', () => {
    expect(addedStatements(draft.code, draft)).toEqual([]);
    expect(addedStatements(draft.code.replace(click, `${click}\n${click}`), draft)).toContain(click.trim());
    expect(addedStatements(draft.code.replace(click, `${click}\n  await page.reload();`), draft)).toEqual(['a new action']);
  });
  it('allows grouping in test.step', () => {
    const script = { code: 'await a.click();', body: ['await a.click();'] };
    expect(addedStatements("await test.step('Sign in', async () => {\n  await a.click();\n});", script)).toEqual([]);
  });
});

it('removes a code fence', () => {
  expect(stripCodeFences('```ts\nlet a;\n```')).toBe('let a;');
  expect(stripCodeFences(null)).toBe('');
});
