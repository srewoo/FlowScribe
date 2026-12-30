/**
 * capture.js: turns page events into recorded actions. Actions describe what
 * the user did ("check", "select"), not the raw events behind it.
 */
import { collapse, controlKind, displayName, eventElement, getRole, isSensitive, isVisible, resolveTarget } from './element-info.js';
import { buildLocators, shadowPath } from './locators.js';
import { getFramePath } from './frame-path.js';
import { PressTracker } from './press.js';
import { HoverTracker } from './reveal.js';

const EVENTS = ['pointerdown', 'pointerup', 'click', 'dblclick', 'contextmenu', 'input', 'change', 'keydown', 'dragstart', 'drop'];
const PRESS_KEYS = new Set(['Enter', 'Escape', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
export const DIALOG_EVENT = 'flowscribe-dialog';
const MASK = '***MASKED***';

const isOwnUi = (element) => !!element.closest?.('[id^="flowscribe-"], [id^="fsp-"], [class*="flowscribe-"], [class^="fsp-"]');

export function describeTarget(element) {
  return {
    kind: controlKind(element),
    tag: element.tagName.toLowerCase(),
    type: element.type && typeof element.type === 'string' ? element.type : '',
    role: getRole(element),
    name: displayName(element).slice(0, 80),
    field: element.getAttribute('name') || element.id || '',
    opensTab: element.getAttribute('target') === '_blank',
    locators: buildLocators(element),
    shadow: shadowPath(element)
  };
}

export class ActionCapture {
  /**
   * @param {(action: object, isUpdate: boolean) => void} send
   * @param {() => boolean} isPicking true while the user picks an element to check
   */
  constructor(send, isPicking) {
    this.send = send;
    this.isPicking = isPicking;
    this.prefix = Math.random().toString(36).slice(2, 10); // every frame and tab counts separately
    this.count = 0;
    this.lastText = new WeakMap(); // field -> text already recorded
    this.typing = null; // { element, action } while the same field is being edited
    this.lastPress = 0;
    this.dragSource = null;
    this.pageHeight = 0;
    this.hover = new HoverTracker();
    this.press = new PressTracker(describeTarget, ({ element, target }) => this.recordClick(element, target));
    this.handle = (event) => this.onEvent(event);
    this.onDialog = (event) => this.recordDialog(event.detail);
    this.onScroll = () => this.watchScroll();
  }

  start() {
    this.framePath = getFramePath();
    this.pageHeight = document.documentElement?.scrollHeight || 0;
    EVENTS.forEach(type => document.addEventListener(type, this.handle, true));
    document.addEventListener(DIALOG_EVENT, this.onDialog);
    window.addEventListener('scroll', this.onScroll, { passive: true });
    this.hover.start();
  }

  stop() {
    EVENTS.forEach(type => document.removeEventListener(type, this.handle, true));
    document.removeEventListener(DIALOG_EVENT, this.onDialog);
    window.removeEventListener('scroll', this.onScroll);
    this.hover.stop();
    this.typing = null;
  }

  record(type, element, data = {}) {
    const action = {
      id: `${this.prefix}-${++this.count}`,
      type,
      timestamp: Date.now(),
      url: location.href,
      ...(element && { target: describeTarget(element) }),
      ...data
    };
    this.typing = null;
    this.deliver(action, false);
    return action;
  }

  deliver(action, isUpdate) {
    if (window.top === window) {
      this.send({ ...action, frame: [] }, isUpdate); // at once: the page may be about to unload
    } else {
      this.framePath.then(frame => this.send({ ...action, frame }, isUpdate));
    }
  }

  onEvent(event) {
    const origin = eventElement(event);
    if (!origin || isOwnUi(origin) || this.isPicking()) return;
    const element = resolveTarget(origin);
    switch (event.type) {
      case 'pointerdown': return this.press.down(event, element);
      case 'pointerup': return this.press.up(event);
      case 'click': return this.onClick(event, element);
      case 'dblclick': return void this.record('dblclick', element);
      case 'contextmenu': return void this.record('rightclick', element);
      case 'input': return this.onInput(element);
      case 'change': return this.onChange(element);
      case 'keydown': return this.onKeydown(event, element);
      case 'dragstart': this.dragSource = describeTarget(origin.closest('[draggable="true"]') || element); return undefined;
      default: return this.onDrop(origin);
    }
  }

  onClick(event, clicked) {
    const press = this.press.take(clicked);
    const element = press?.element || clicked;
    const kind = controlKind(element);
    if (kind === 'file') {
      // The page opened the file chooser itself; the upload step replaces that click.
      this.send({ type: 'file-chooser' }, false);
      return;
    }
    if (!event.isTrusted) return;                                              // dispatched by a script
    if (['checkbox', 'radio', 'select'].includes(kind)) return;                // recorded by "change"
    if (element.tagName === 'OPTION') return;
    if (element.tagName === 'LABEL' && element.control) return;                // the control reports it
    if (event.detail === 0 && Date.now() - this.lastPress < 200) return;       // Enter already recorded
    this.recordClick(element, press?.target);
  }

  recordClick(element, target = describeTarget(element)) {
    const trigger = this.hover.triggerFor(element);
    if (trigger && isVisible(trigger)) this.record('hover', resolveTarget(trigger));
    this.record('click', null, { target });
  }

  onInput(element) {
    const kind = controlKind(element);
    if (kind !== 'text' && kind !== 'editable') return;
    const sensitive = isSensitive(element);
    const text = kind === 'editable' ? element.innerText : element.value;
    const value = sensitive ? MASK : text;
    if (this.lastText.get(element) === text) return; // leaving a field reports the same text again
    this.lastText.set(element, text);
    if (this.typing?.element === element) {
      const { action } = this.typing;
      if (action.value === value) return;
      Object.assign(action, { value, timestamp: Date.now() });
      this.deliver(action, true);
      return;
    }
    const action = this.record('input', element, { value, ...(sensitive && { sensitive }) });
    this.typing = { element, action };
  }

  onChange(element) {
    switch (controlKind(element)) {
      case 'checkbox':
      case 'radio': {
        // Styled checkboxes hide the real input; the user clicked its label.
        const canBeSeen = isVisible(element) && element.offsetWidth > 1 && getComputedStyle(element).opacity !== '0';
        const label = canBeSeen ? null : Array.from(element.labels || []).find(isVisible);
        if (label) this.record('click', label);
        else this.record('check', element, { checked: element.checked });
        return;
      }
      case 'select': {
        const options = Array.from(element.selectedOptions);
        this.record('select', element, { values: options.map(o => o.value), labels: options.map(o => collapse(o.textContent)) });
        return;
      }
      case 'file':
        this.record('upload', element, { files: Array.from(element.files).map(file => file.name) });
        return;
      default:
        this.onInput(element); // browsers fill saved values without an input event
    }
  }

  onKeydown(event, element) {
    if (!PRESS_KEYS.has(event.key) || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    const kind = controlKind(element);
    if (['select', 'checkbox', 'radio'].includes(kind) && event.key !== 'Enter') return;
    this.lastPress = Date.now();
    this.record('press', element, { key: event.shiftKey ? `Shift+${event.key}` : event.key });
  }

  onDrop(origin) {
    const source = this.dragSource;
    this.dragSource = null;
    if (!source) return;
    const zone = origin.closest('[data-testid], [id], [role]') || origin;
    this.record('drag', null, { target: source, to: describeTarget(zone) });
  }

  /** Only scrolling that loads more content matters; other steps scroll by themselves. */
  watchScroll() {
    const page = document.documentElement;
    if (this.scrollTimer || window.scrollY + window.innerHeight < page.scrollHeight - 200) return;
    const before = page.scrollHeight;
    this.scrollTimer = setTimeout(() => {
      this.scrollTimer = null;
      if (page.scrollHeight > before + 50) this.record('scroll', null);
    }, 1000);
  }

  recordDialog(detail) {
    let dialog;
    try { dialog = JSON.parse(detail); } catch { return; }
    if (!['alert', 'confirm', 'prompt'].includes(dialog.kind)) return;
    this.record('dialog', null, {
      dialog: { kind: dialog.kind, message: String(dialog.message).slice(0, 200), accepted: !!dialog.accepted, text: String(dialog.text ?? '') }
    });
  }
}
