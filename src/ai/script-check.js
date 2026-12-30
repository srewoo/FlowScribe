/**
 * script-check.js: decides whether an AI answer can be shown. It must parse,
 * and it must still contain every statement of the draft, in order.
 */
import { parse } from 'acorn';

export function stripCodeFences(code) {
  return String(code || '').trim().replace(/^```[\w+-]*[ \t]*\n?/, '').replace(/\n?```\s*$/, '').trim();
}

/** Quote style, spacing and semicolons may change; nothing else may. */
const normalize = (code) => code.replace(/["']/g, "'").replace(/[\s;]+/g, '');
const isStatement = (line) => /\w/.test(line) && !/^\s*(\/\/|#)/.test(line);

/** Draft statements missing from the script, as readable lines. */
export function missingStatements(script, { code, body }) {
  const withoutComments = script.split('\n').filter(isStatement).join('\n');
  const text = normalize(withoutComments);
  const missing = [];
  let position = 0;
  body.filter(isStatement).forEach(line => {
    const wanted = normalize(line);
    const found = text.indexOf(wanted, position);
    if (found === -1) missing.push(line.trim());
    else position = found + wanted.length;
  });
  code.split('\n').filter(line => /^\s*(import|from)\s|require\(/.test(line))
    .forEach(line => { if (!text.includes(normalize(line))) missing.push(line.trim()); });
  return missing;
}

const count = (text, part) => text.split(part).length - 1;

/** Draft statements the script repeats, plus actions it adds. Grouping with test.step is allowed. */
export function addedStatements(script, { code, body }) {
  const clean = (text) => normalize(text.split('\n').filter(isStatement).join('\n'));
  const [after, before] = [clean(script), clean(code)];
  const repeated = [...new Set(body.filter(line => /\w\W*\(/.test(line) && isStatement(line)))]
    .filter(line => count(after, normalize(line)) > count(before, normalize(line))).map(line => line.trim());
  const actions = (text) => count(text, 'await') - count(text, 'awaittest.step(') + count(text, 'cy.');
  if (repeated.length === 0 && actions(after) > actions(before)) return ['a new action'];
  return repeated;
}

const CLOSERS = { ')': '(', ']': '[', '}': '{' };

/** End of the string, comment or pattern starting at `i`, or `i` when none starts there. */
function skipLiteral(code, i, language) {
  const rest = code.slice(i);
  const patterns = [
    language === 'python' ? /^#.*/ : /^\/\/.*/,
    ...(language === 'python' ? [/^"""[\s\S]*?"""/] : [/^\/\*[\s\S]*?\*\//]),
    /^"(?:[^"\\\n]|\\.)*"/, /^'(?:[^'\\\n]|\\.)*'/,
    ...(language === 'typescript' ? [/^`(?:[^`\\]|\\[\s\S])*`/] : [])
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(rest);
    if (match) return i + match[0].length;
  }
  if (/["'`]/.test(rest[0])) return -1; // opened and never closed
  if (language === 'typescript' && rest[0] === '/' && /(^|[(,=:[!&|?{};>])\s*$/.test(code.slice(Math.max(0, i - 20), i))) {
    const match = /^\/(?:[^/\\\n[]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\/\w*/.exec(rest);
    if (match) return i + match[0].length;
  }
  return i;
}

/** For languages without a parser here: every bracket and string is closed. */
export function isBalanced(code, language) {
  const open = [];
  for (let i = 0; i < code.length;) {
    const end = skipLiteral(code, i, language);
    if (end === -1) return false;
    if (end > i) { i = end; continue; }
    const char = code[i];
    if ('([{'.includes(char)) open.push(char);
    else if (CLOSERS[char] && open.pop() !== CLOSERS[char]) return false;
    i++;
  }
  return open.length === 0;
}

/** @returns {string|null} what is wrong, or null */
export function syntaxProblem(code, language) {
  if (language !== 'javascript') return isBalanced(code, language) ? null : 'a bracket or quote is not closed';
  try {
    parse(code, { ecmaVersion: 'latest', sourceType: 'module', allowReturnOutsideFunction: false });
    return null;
  } catch (error) {
    return error.message;
  }
}
