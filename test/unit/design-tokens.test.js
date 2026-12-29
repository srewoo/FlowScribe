import fs from 'fs';
import path from 'path';

const css = fs.readFileSync(path.join(__dirname, '../../src/styles/tokens.css'), 'utf8');

function readTheme(name) {
  const block = css.match(new RegExp(`:root\\[data-theme="${name}"\\] \\{([^}]*)\\}`))[1];
  return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)].map(m => [m[1], m[2]]));
}

function luminance(hex) {
  const [r, g, b] = [1, 3, 5]
    .map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const dark = readTheme('dark');
const themes = { dark, light: { ...dark, ...readTheme('light') } };
const surfaces = ['surface-base', 'surface-raised', 'surface-hover'];
const textColours = ['text-primary', 'text-secondary', 'text-muted', 'danger', 'success', 'warning'];

describe.each(Object.entries(themes))('%s theme contrast', (_name, t) => {
  test.each(textColours.flatMap(c => surfaces.map(s => [c, s])))('%s on %s is at least 4.5:1', (c, s) => {
    expect(contrast(t[c], t[s])).toBeGreaterThanOrEqual(4.5);
  });

  test.each([
    ['on-accent', 'accent'], ['on-accent', 'accent-hover'], ['on-danger', 'danger'], ['on-danger', 'danger-hover'],
    ['accent', 'surface-base'], ['text-primary', 'accent-subtle'], ['code-text', 'surface-code']
  ])('%s on %s is at least 4.5:1', (c, s) => {
    expect(contrast(t[c], t[s])).toBeGreaterThanOrEqual(4.5);
  });

  test.each(['surface-base', 'surface-raised', 'surface-hover'])('control border on %s is at least 3:1', (s) => {
    expect(contrast(t['border-control'], t[s])).toBeGreaterThanOrEqual(3);
  });
});
