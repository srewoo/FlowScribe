/**
 * press.js: remembers what the mouse went down on. Many menus choose an option
 * at that moment and remove it, so its click event never comes or lands on
 * whatever is behind it.
 */
import { isVisible } from './element-info.js';

export class PressTracker {
  /** @param {(element: Element) => object} describe @param {(press: object) => void} onLostClick */
  constructor(describe, onLostClick) {
    this.describe = describe;
    this.onLostClick = onLostClick;
    this.press = null;
  }

  /** Described before the page reacts: this is the state a script will find. */
  down(event, element) {
    const isPlainPress = event.isTrusted && event.button === 0 && event.pointerType === 'mouse';
    this.press = isPlainPress ? { element, target: this.describe(element), x: event.clientX, y: event.clientY } : null;
  }

  up(event) {
    const { press } = this;
    if (!press) return;
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > 5) { this.press = null; return; } // a drag
    // The browser sends the click, if there is one, before any timer runs.
    setTimeout(() => {
      if (this.press !== press) return;
      this.press = null;
      if (this.isGone(press)) this.onLostClick(press);
    }, 0);
  }

  isGone({ element }) { return !element.isConnected || !isVisible(element); }

  /**
   * The press this click belongs to, if any. A control that redraws itself while
   * pressed gets no click of its own: the browser sends it to what surrounds it.
   */
  take(clicked) {
    const { press } = this;
    this.press = null;
    return press && (clicked.contains(press.element) || this.isGone(press)) ? press : null;
  }
}
