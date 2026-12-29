/**
 * The element's classes as text. On SVG elements `className` is an object, so
 * reading it directly breaks string methods; the attribute is always text.
 */
export function getClassName(element) {
  return element?.getAttribute?.('class') || '';
}
