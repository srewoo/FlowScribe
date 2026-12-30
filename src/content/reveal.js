/**
 * reveal.js: finds the element whose hover made another element appear, so a
 * menu item click is preceded by the hover that opens its menu.
 */

const REVEALS = /display|visibility|opacity|max-height|height|transform|pointer-events|clip/;
const WINDOW_MS = 400;

function* hoverRules(rules) {
  for (const rule of rules) {
    if (rule.selectorText?.includes(':hover') && REVEALS.test(rule.style.cssText)) yield rule;
    if (rule.cssRules?.length) yield* hoverRules(rule.cssRules);
  }
}

function matching(selector, element) {
  try { return element.closest(selector); } catch { return null; }
}

/** `.menu:hover .items` on an item inside `.items` gives `.menu`. */
function cssTrigger(element) {
  for (const sheet of element.ownerDocument.styleSheets) {
    let rules;
    try { rules = sheet.cssRules; } catch { continue; } // stylesheet from another site
    for (const rule of hoverRules(rules)) {
      for (const selector of rule.selectorText.split(',')) {
        const at = selector.indexOf(':hover');
        const rest = selector.slice(at + 6).trim();
        if (at < 1 || !rest) continue; // styles the hovered element itself
        const revealed = matching(selector.replace(/:hover/g, ''), element);
        const trigger = revealed && matching(selector.slice(0, at), revealed);
        if (trigger && trigger !== element) return trigger;
      }
    }
  }
  return null;
}

export class HoverTracker {
  constructor() {
    this.hovered = null;
    this.hoveredAt = 0;
    this.revealedBy = new WeakMap();
    this.onOver = (event) => { this.hovered = event.composedPath()[0]; this.hoveredAt = Date.now(); };
    this.onDown = () => { this.hovered = null; }; // what follows a press is caused by the click
    this.observer = new MutationObserver(changes => this.onChange(changes));
  }

  start() {
    document.addEventListener('mouseover', this.onOver, true);
    document.addEventListener('mousedown', this.onDown, true);
    this.observer.observe(document, {
      subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'open', 'data-state']
    });
  }

  stop() {
    document.removeEventListener('mouseover', this.onOver, true);
    document.removeEventListener('mousedown', this.onDown, true);
    this.observer.disconnect();
  }

  onChange(changes) {
    if (!this.hovered || Date.now() - this.hoveredAt > WINDOW_MS) return;
    for (const change of changes) {
      const nodes = change.type === 'childList' ? change.addedNodes : [change.target];
      nodes.forEach(node => {
        if (node.nodeType === 1 && !this.revealedBy.has(node) && !node.contains(this.hovered)) this.revealedBy.set(node, this.hovered);
      });
    }
  }

  triggerFor(element) {
    for (let node = element; node; node = node.parentElement) {
      const trigger = this.revealedBy.get(node);
      if (trigger?.isConnected && trigger !== element && !element.contains(trigger)) return trigger;
    }
    return cssTrigger(element);
  }
}
