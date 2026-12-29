import { getClassName } from '../../src/utils/class-name.js';

describe('getClassName', () => {
  const element = (cls) => ({ className: { baseVal: cls }, getAttribute: () => cls });
  it('returns text for SVG elements, whose className is an object', () => {
    expect(getClassName(element('icon icon-cart'))).toBe('icon icon-cart');
  });
  it('returns empty text without a class or element', () => {
    expect(getClassName(element(null))).toBe('');
    expect(getClassName(null)).toBe('');
  });
});
