
import { getClassName } from '../utils/class-name.js';
// Debug mode - set to false for production
const DEBUG_MODE = false;
const Logger = {
  log: (...args) => DEBUG_MODE && console.log("[FlowScribe]", ...args),
  warn: (...args) => DEBUG_MODE && console.warn("[FlowScribe]", ...args),
  error: (...args) => console.error("[FlowScribe]", ...args),
  debug: (...args) => DEBUG_MODE && console.debug("[FlowScribe]", ...args)
};
/**
 * Draggable Floating Recording Indicator
 * Shows a pill-shaped indicator when recording is active
 */

class RecordingIndicator {
  constructor() {
    this.indicator = null;
    this.isDragging = false;
    this.dragOffset = { x: 0, y: 0 };
    this.position = this.loadPosition();
  }

  /**
   * Create and inject the floating indicator
   */
  create() {
    if (this.indicator) return;

    // Create indicator container
    this.indicator = document.createElement('div');
    this.indicator.id = 'flowscribe-recording-indicator';
    this.indicator.className = 'flowscribe-floating-indicator';

    // Create content
    this.indicator.innerHTML = `
      <div class="flowscribe-indicator-content">
        <div class="flowscribe-pulse-dot"></div>
        <span class="flowscribe-indicator-text">FlowScribe Recording</span>
        <span class="flowscribe-action-count">0 actions</span>
      </div>
    `;

    // Inject styles
    this.injectStyles();

    // Set initial position
    this.indicator.style.left = this.position.x + 'px';
    this.indicator.style.top = this.position.y + 'px';

    // Add event listeners
    this.setupEventListeners();

    // Allow page interactions through the indicator by default
    this.enablePassthrough();

    // Add to page (check if body exists to avoid null error on chrome://newtab)
    const appendTarget = document.body || document.documentElement;
    if (appendTarget) {
      appendTarget.appendChild(this.indicator);

      // Animate in
      setTimeout(() => {
        this.indicator.classList.add('flowscribe-visible');
      }, 100);
    } else {
      Logger.warn('FlowScribe: Cannot create indicator - no document body available');
    }
  }

  /**
   * Inject CSS styles for the indicator
   */
  injectStyles() {
    if (document.getElementById('flowscribe-indicator-styles')) return;

    const style = document.createElement('style');
    style.id = 'flowscribe-indicator-styles';
    style.textContent = `
      /* One layer below the panel, so it never covers the panel's controls */
      .flowscribe-floating-indicator {
        position: fixed;
        z-index: 2147483646;
        background: #b82c45;
        color: #fdfdff;
        padding: 8px 16px;
        border: 1px solid rgba(253, 253, 255, 0.24);
        border-radius: 8px;
        box-shadow: 0 8px 24px rgba(28, 32, 72, 0.24);
        cursor: move;
        user-select: none;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        line-height: 1.5;
        transition: transform 200ms ease-out, opacity 200ms ease-out;
        opacity: 0;
        transform: translateY(-8px);
      }

      .flowscribe-floating-indicator.flowscribe-visible {
        opacity: 1;
        transform: translateY(0);
      }

      .flowscribe-floating-indicator.flowscribe-dragging { cursor: grabbing; }

      .flowscribe-indicator-content {
        display: flex;
        align-items: center;
        gap: 8px;
        white-space: nowrap;
      }

      .flowscribe-pulse-dot {
        width: 8px;
        height: 8px;
        background: #fdfdff;
        border-radius: 50%;
        flex-shrink: 0;
      }

      .flowscribe-indicator-text { font-size: 14px; font-weight: 600; }

      .flowscribe-action-count {
        font-size: 13px;
        font-variant-numeric: tabular-nums;
      }

      /* Paused: a hollow square marker as well as the colour and text */
      .flowscribe-floating-indicator.flowscribe-paused { background: #835500; }

      .flowscribe-floating-indicator.flowscribe-paused .flowscribe-pulse-dot {
        border-radius: 0;
        background: transparent;
        box-shadow: inset 0 0 0 2px #fdfdff;
      }

      @media (prefers-reduced-motion: reduce) {
        .flowscribe-floating-indicator { transition: none; }
      }

      /* Smooth drag animation */
      .flowscribe-floating-indicator.flowscribe-smooth-drag {
        transition: left 0.1s ease, top 0.1s ease;
      }
    `;

    // Safe append - check if head exists
    const headTarget = document.head || document.documentElement;
    if (headTarget) {
      headTarget.appendChild(style);
    }
  }

  /**
   * Setup drag and click event listeners
   */
  setupEventListeners() {
    let clickStartTime = 0;
    let clickStartPos = { x: 0, y: 0 };

    // Mouse events
    this.indicator.addEventListener('mousedown', (e) => {
      e.preventDefault();
      clickStartTime = Date.now();
      clickStartPos = { x: e.clientX, y: e.clientY };
      this.startDrag(e.clientX, e.clientY);
    });

    // Document-level handlers stored as instance props so they can be removed in remove()
    this._onDocMouseMove = (e) => {
      if (this.isDragging) {
        e.preventDefault();
        this.drag(e.clientX, e.clientY);
      }
    };
    document.addEventListener('mousemove', this._onDocMouseMove);

    this._onDocMouseUp = (e) => {
      if (this.isDragging) {
        this.stopDrag();

        // Check if it was a click (not a drag)
        const timeDiff = Date.now() - clickStartTime;
        const distance = Math.sqrt(
          Math.pow(e.clientX - clickStartPos.x, 2) +
          Math.pow(e.clientY - clickStartPos.y, 2)
        );

        if (timeDiff < 300 && distance < 10) {
          this.handleClick();
        }
      }
    };
    document.addEventListener('mouseup', this._onDocMouseUp);

    // Touch events for mobile
    this.indicator.addEventListener('touchstart', (e) => {
      e.preventDefault();
      clickStartTime = Date.now();
      const touch = e.touches[0];
      clickStartPos = { x: touch.clientX, y: touch.clientY };
      this.startDrag(touch.clientX, touch.clientY);
    });

    this._onDocTouchMove = (e) => {
      if (this.isDragging && e.touches.length > 0) {
        e.preventDefault();
        const touch = e.touches[0];
        this.drag(touch.clientX, touch.clientY);
      }
    };
    document.addEventListener('touchmove', this._onDocTouchMove);

    this._onDocTouchEnd = (e) => {
      if (this.isDragging) {
        this.stopDrag();

        // Check if it was a tap
        const timeDiff = Date.now() - clickStartTime;
        const touch = e.changedTouches[0];
        const distance = Math.sqrt(
          Math.pow(touch.clientX - clickStartPos.x, 2) +
          Math.pow(touch.clientY - clickStartPos.y, 2)
        );

        if (timeDiff < 300 && distance < 10) {
          this.handleClick();
        }
      }
    };
    document.addEventListener('touchend', this._onDocTouchEnd);
  }

  /**
   * Start dragging
   */
  startDrag(clientX, clientY) {
    this.isDragging = true;
    this.indicator.classList.add('flowscribe-dragging');
    this.indicator.classList.remove('flowscribe-smooth-drag');

    const rect = this.indicator.getBoundingClientRect();
    this.dragOffset = {
      x: clientX - rect.left,
      y: clientY - rect.top
    };

    document.body.style.cursor = 'grabbing';
  }

  /**
   * Handle dragging movement
   */
  drag(clientX, clientY) {
    if (!this.isDragging) return;

    let x = clientX - this.dragOffset.x;
    let y = clientY - this.dragOffset.y;

    // Keep within viewport bounds
    const rect = this.indicator.getBoundingClientRect();
    const maxX = window.innerWidth - rect.width;
    const maxY = window.innerHeight - rect.height;

    x = Math.max(0, Math.min(x, maxX));
    y = Math.max(0, Math.min(y, maxY));

    this.indicator.style.left = x + 'px';
    this.indicator.style.top = y + 'px';

    this.position = { x, y };
  }

  /**
   * Stop dragging
   */
  stopDrag() {
    this.isDragging = false;
    this.indicator.classList.remove('flowscribe-dragging');
    this.indicator.classList.add('flowscribe-smooth-drag');
    document.body.style.cursor = '';

    // Save position
    this.savePosition();

    // Snap to edge if close
    this.snapToEdge();
  }

  /**
   * Snap to edge if within threshold
   */
  snapToEdge() {
    const rect = this.indicator.getBoundingClientRect();
    const threshold = 20;
    const snapDuration = 200;

    let x = this.position.x;
    let y = this.position.y;

    // Snap to left edge
    if (x < threshold) {
      x = 10;
    }

    // Snap to right edge
    if (x > window.innerWidth - rect.width - threshold) {
      x = window.innerWidth - rect.width - 10;
    }

    // Snap to top edge
    if (y < threshold) {
      y = 10;
    }

    // Snap to bottom edge
    if (y > window.innerHeight - rect.height - threshold) {
      y = window.innerHeight - rect.height - 10;
    }

    if (x !== this.position.x || y !== this.position.y) {
      this.indicator.style.transition = `left ${snapDuration}ms ease, top ${snapDuration}ms ease`;
      this.indicator.style.left = x + 'px';
      this.indicator.style.top = y + 'px';
      this.position = { x, y };

      setTimeout(() => {
        this.indicator.style.transition = '';
      }, snapDuration);

      this.savePosition();
    }
  }

  /**
   * Allow clicks/typing to pass through to the page beneath the indicator.
   * The indicator only becomes interactive when the mouse is directly over it.
   */
  enablePassthrough() {
    this.indicator.style.pointerEvents = 'none';

    this._hoverDetector = (e) => {
      if (!this.indicator || this.isDragging) return;
      const rect = this.indicator.getBoundingClientRect();
      const isOver = e.clientX >= rect.left && e.clientX <= rect.right &&
                     e.clientY >= rect.top && e.clientY <= rect.bottom;
      this.indicator.style.pointerEvents = isOver ? 'auto' : 'none';
    };
    document.addEventListener('mousemove', this._hoverDetector);
  }

  /**
   * Handle click on indicator
   */
  handleClick() {
    Logger.log('FlowScribe indicator clicked — restoring panel');
    const panel = getOrCreatePanel();
    if (panel.container) {
      panel.show();
    } else {
      panel.create();
    }
  }

  /**
   * Update action count
   */
  updateActionCount(count) {
    if (!this.indicator) return;
    const countElement = this.indicator.querySelector('.flowscribe-action-count');
    if (countElement) {
      countElement.textContent = `${count} action${count !== 1 ? 's' : ''}`;
    }
  }

  /**
   * Set paused state
   */
  setPaused(paused) {
    if (!this.indicator) return;
    if (paused) {
      this.indicator.classList.add('flowscribe-paused');
      const textElement = this.indicator.querySelector('.flowscribe-indicator-text');
      if (textElement) {
        textElement.textContent = 'FlowScribe Paused';
      }
    } else {
      this.indicator.classList.remove('flowscribe-paused');
      const textElement = this.indicator.querySelector('.flowscribe-indicator-text');
      if (textElement) {
        textElement.textContent = 'FlowScribe Recording';
      }
    }
  }

  /**
   * Remove the indicator
   */
  remove() {
    if (this._hoverDetector) {
      document.removeEventListener('mousemove', this._hoverDetector);
      this._hoverDetector = null;
    }
    if (this._onDocMouseMove) {
      document.removeEventListener('mousemove', this._onDocMouseMove);
      this._onDocMouseMove = null;
    }
    if (this._onDocMouseUp) {
      document.removeEventListener('mouseup', this._onDocMouseUp);
      this._onDocMouseUp = null;
    }
    if (this._onDocTouchMove) {
      document.removeEventListener('touchmove', this._onDocTouchMove);
      this._onDocTouchMove = null;
    }
    if (this._onDocTouchEnd) {
      document.removeEventListener('touchend', this._onDocTouchEnd);
      this._onDocTouchEnd = null;
    }
    if (this.indicator) {
      this.indicator.classList.remove('flowscribe-visible');
      setTimeout(() => {
        if (this.indicator && this.indicator.parentNode) {
          this.indicator.parentNode.removeChild(this.indicator);
        }
        this.indicator = null;
      }, 300);
    }
  }

  /**
   * Load saved position from localStorage
   */
  loadPosition() {
    try {
      const saved = localStorage.getItem('flowscribe-indicator-position');
      if (saved) {
        return JSON.parse(saved);
      }
    } catch (e) {
      Logger.warn('Failed to load indicator position:', e);
    }

    // Default position (top-right)
    return {
      x: Math.max(0, window.innerWidth - 300), // room for a four-digit count
      y: 20
    };
  }

  /**
   * Save position to localStorage
   */
  savePosition() {
    try {
      localStorage.setItem('flowscribe-indicator-position', JSON.stringify(this.position));
    } catch (e) {
      Logger.warn('Failed to save indicator position:', e);
    }
  }

  /**
   * Update position on window resize
   */
  handleResize() {
    if (!this.indicator) return;

    const rect = this.indicator.getBoundingClientRect();
    const maxX = window.innerWidth - rect.width;
    const maxY = window.innerHeight - rect.height;

    let x = Math.min(this.position.x, maxX);
    let y = Math.min(this.position.y, maxY);

    x = Math.max(0, x);
    y = Math.max(0, y);

    if (x !== this.position.x || y !== this.position.y) {
      this.indicator.style.left = x + 'px';
      this.indicator.style.top = y + 'px';
      this.position = { x, y };
      this.savePosition();
    }
  }
}

// Export for use in content script
if (typeof window !== 'undefined') {
  window.RecordingIndicator = RecordingIndicator;
}

// Export for module systems
if (typeof module !== 'undefined' && module.exports) {
  module.exports = RecordingIndicator;
}
/**
 * Floating Panel - Persistent in-page UI
 * Three modes: minimized (pill), normal (420px), maximized (800px)
 */
class FloatingPanel {
  constructor() {
    this.container = null;
    this.pillBar = null;
    this.iframe = null;
    this.isDragging = false;
    this.dragOffset = { x: 0, y: 0 };
    this.isMaximized = false;
    this.isMinimized = false;
    this.defaultWidth = 420;
    this.defaultHeight = 600;
    this.maxWidth = 800;
    this.maxHeight = '92vh';
    this.position = this.loadPosition();
    this.stylesInjected = false;

    // SVG icon for FlowScribe (document/pen icon)
    this.iconSvg = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line></svg>`;
  }

  create() {
    if (this.container) {
      this.showPanel();
      return;
    }

    this.injectStyles();
    this.createPanel();
    this.createPillBar();
    this.setupMessageListener();
  }

  createPanel() {
    this.container = document.createElement('div');
    this.container.id = 'flowscribe-panel';
    this.container.className = 'fsp';
    this.container.style.right = '16px';
    this.container.style.top = this.position.y + 'px';
    this.container.style.width = this.defaultWidth + 'px';
    this.container.style.height = this.defaultHeight + 'px';

    // Title bar
    const titleBar = document.createElement('div');
    titleBar.className = 'fsp-titlebar';
    titleBar.innerHTML = `
      <div class="fsp-title-left">
        <span class="fsp-icon">${this.iconSvg}</span>
        <span class="fsp-title">FlowScribe</span>
      </div>
      <div class="fsp-controls">
        <button class="fsp-ctrl" type="button" id="fsp-min" title="Minimize" aria-label="Minimize FlowScribe panel">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="5" y1="12" x2="19" y2="12"/></svg>
        </button>
        <button class="fsp-ctrl" type="button" id="fsp-max" title="Maximize" aria-label="Maximize FlowScribe panel">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg>
        </button>
        <button class="fsp-ctrl fsp-ctrl-close" type="button" id="fsp-close" title="Close" aria-label="Close FlowScribe panel">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
    `;

    this.iframe = document.createElement('iframe');
    this.iframe.src = chrome.runtime.getURL('popup.html');
    this.iframe.className = 'fsp-iframe';
    this.iframe.setAttribute('allow', 'clipboard-write');

    this.container.appendChild(titleBar);
    this.container.appendChild(this.iframe);

    const target = document.body || document.documentElement;
    if (target) target.appendChild(this.container);

    this.setupDrag(titleBar);
    this.container.querySelector('#fsp-min').addEventListener('click', () => this.minimize());
    this.container.querySelector('#fsp-max').addEventListener('click', () => this.toggleMaximize());
    this.container.querySelector('#fsp-close').addEventListener('click', () => this.close());

    requestAnimationFrame(() => this.container.classList.add('fsp-visible'));
  }

  createPillBar() {
    if (this.pillBar) return;

    this.pillBar = document.createElement('button');
    this.pillBar.type = 'button';
    this.pillBar.title = 'Open the FlowScribe panel';
    this.pillBar.id = 'flowscribe-pill';
    this.pillBar.className = 'fsp-pill';
    this.pillBar.innerHTML = `
      <span class="fsp-pill-icon">${this.iconSvg}</span>
      <span class="fsp-pill-text">FlowScribe</span>
      <svg class="fsp-pill-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polyline points="18 15 12 9 6 15"/></svg>
    `;
    this.pillBar.style.display = 'none';
    this.pillBar.addEventListener('click', () => this.showPanel());

    const target = document.body || document.documentElement;
    if (target) target.appendChild(this.pillBar);
  }

  injectStyles() {
    if (this.stylesInjected) return;
    this.stylesInjected = true;

    const style = document.createElement('style');
    style.id = 'flowscribe-panel-styles';
    style.textContent = `
      /* ===== PANEL ===== */
      .fsp {
        position: fixed;
        z-index: 2147483647;
        background: #1a1b26;
        border: 1px solid #737aa2;
        border-radius: 12px;
        box-shadow: 0 8px 24px rgba(28, 32, 72, 0.24);
        overflow: hidden;
        opacity: 0;
        transform: translateY(8px);
        transition: opacity 200ms ease-out, transform 200ms ease-out;
        display: flex;
        flex-direction: column;
        box-sizing: border-box;
        max-width: calc(100vw - 32px);
        max-height: calc(100vh - 32px);
      }
      .fsp.fsp-visible {
        opacity: 1;
        transform: translateY(0);
      }
      .fsp.fsp-dragging { cursor: grabbing; }

      /* ===== TITLE BAR ===== */
      .fsp-titlebar {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 4px 8px 4px 16px;
        background: #1a1b26;
        color: #dbe1f8;
        cursor: move;
        user-select: none;
        flex-shrink: 0;
      }
      .fsp-title-left {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .fsp-icon { display: flex; }
      .fsp-title {
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        font-size: 13px;
        font-weight: 600;
        color: #dbe1f8;
      }
      .fsp-controls {
        display: flex;
        gap: 4px;
      }
      .fsp-ctrl {
        width: 32px;
        height: 32px;
        border: none;
        border-radius: 8px;
        background: transparent;
        color: #b1b9da;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: background-color 150ms ease-out, color 150ms ease-out;
        padding: 0;
      }
      .fsp-ctrl:hover {
        background: #2a2d41;
        color: #dbe1f8;
      }
      .fsp-ctrl:focus-visible,
      .fsp-pill:focus-visible {
        outline: 2px solid #7aa2f7;
        outline-offset: 2px;
      }

      /* ===== IFRAME ===== */
      .fsp-iframe {
        flex: 1;
        width: 100%;
        min-height: 0;
        border: none;
        background: #1a1b26;
      }

      /* ===== MINIMIZED BAR ===== */
      .fsp-pill {
        position: fixed;
        z-index: 2147483647;
        bottom: 24px;
        right: 24px;
        display: flex;
        align-items: center;
        gap: 8px;
        min-height: 44px;
        padding: 0 16px;
        background: #1a1b26;
        color: #dbe1f8;
        border: 1px solid #737aa2;
        border-radius: 8px;
        box-shadow: 0 8px 24px rgba(28, 32, 72, 0.24);
        cursor: pointer;
        user-select: none;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        transition: background-color 150ms ease-out;
      }
      .fsp-pill:hover { background: #2a2d41; }
      .fsp-pill-icon { display: flex; }
      .fsp-pill-text {
        font-size: 14px;
        font-weight: 600;
      }

      @media (prefers-reduced-motion: reduce) {
        .fsp, .fsp-ctrl, .fsp-pill { transition: none; }
      }
    `;

    const head = document.head || document.documentElement;
    if (head) head.appendChild(style);
  }

  setupDrag(titleBar) {
    titleBar.addEventListener('mousedown', (e) => {
      if (e.target.closest('.fsp-ctrl')) return;
      e.preventDefault();
      this.isDragging = true;
      this.container.classList.add('fsp-dragging');
      const rect = this.container.getBoundingClientRect();
      this.dragOffset = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      // Store the current right value so we can switch to left positioning
      this.container.style.left = rect.left + 'px';
      this.container.style.right = 'auto';
      document.body.style.cursor = 'grabbing';
    });

    this._onDragMouseMove = (e) => {
      if (!this.isDragging) return;
      e.preventDefault();
      let x = e.clientX - this.dragOffset.x;
      let y = e.clientY - this.dragOffset.y;
      x = Math.max(0, Math.min(x, window.innerWidth - 100));
      y = Math.max(0, Math.min(y, window.innerHeight - 40));
      this.container.style.left = x + 'px';
      this.container.style.top = y + 'px';
      this.position = { x, y };
    };
    document.addEventListener('mousemove', this._onDragMouseMove);

    this._onDragMouseUp = () => {
      if (!this.isDragging) return;
      this.isDragging = false;
      this.container.classList.remove('fsp-dragging');
      document.body.style.cursor = '';
      this.savePosition();
    };
    document.addEventListener('mouseup', this._onDragMouseUp);
  }

  setupMessageListener() {
    window.addEventListener('message', (event) => {
      if (!event.data || !event.data.type) return;
      if (!event.data.type.startsWith('flowscribe-')) return;
      switch (event.data.type) {
        case 'flowscribe-minimize': this.minimize(); break;
        case 'flowscribe-maximize': this.toggleMaximize(); break;
        case 'flowscribe-close': this.close(); break;
      }
    });
  }

  minimize() {
    this.isMinimized = true;
    if (this.container) {
      this.container.style.display = 'none';
    }
    if (this.pillBar) {
      this.pillBar.style.display = 'flex';
    }
  }

  showPanel() {
    this.isMinimized = false;
    if (this.pillBar) {
      this.pillBar.style.display = 'none';
    }
    if (this.container) {
      this.container.style.display = 'flex';
      this.container.classList.add('fsp-visible');
    }
  }

  toggleMaximize() {
    if (!this.container) return;
    if (this.isMaximized) {
      this.container.style.width = this.defaultWidth + 'px';
      this.container.style.height = this.defaultHeight + 'px';
      this.container.style.right = '16px';
      this.container.style.left = 'auto';
      this.container.style.top = this.position.y + 'px';
    } else {
      this.container.style.width = this.maxWidth + 'px';
      this.container.style.height = this.maxHeight;
      this.container.style.right = '16px';
      this.container.style.left = 'auto';
      this.container.style.top = '4vh';
    }
    this.isMaximized = !this.isMaximized;
  }

  show() {
    if (this.isMinimized) {
      this.showPanel();
    } else if (this.container) {
      this.container.style.display = 'flex';
      this.container.classList.add('fsp-visible');
    }
  }

  close() {
    if (this._onDragMouseMove) {
      document.removeEventListener('mousemove', this._onDragMouseMove);
      this._onDragMouseMove = null;
    }
    if (this._onDragMouseUp) {
      document.removeEventListener('mouseup', this._onDragMouseUp);
      this._onDragMouseUp = null;
    }
    if (this.container) {
      this.container.classList.remove('fsp-visible');
      setTimeout(() => {
        if (this.container && this.container.parentNode) {
          this.container.parentNode.removeChild(this.container);
        }
        this.container = null;
        this.iframe = null;
        this.isMaximized = false;
        this.isMinimized = false;
      }, 250);
    }
    if (this.pillBar && this.pillBar.parentNode) {
      this.pillBar.parentNode.removeChild(this.pillBar);
      this.pillBar = null;
    }
  }

  toggle() {
    if (this.isMinimized) {
      this.showPanel();
    } else if (this.container) {
      this.minimize();
    } else {
      this.create();
    }
  }

  isVisible() {
    return this.container && this.container.style.display !== 'none';
  }

  loadPosition() {
    try {
      const saved = localStorage.getItem('flowscribe-panel-position');
      if (saved) return JSON.parse(saved);
    } catch (e) { /* ignore */ }
    return { x: window.innerWidth - 440, y: 20 };
  }

  savePosition() {
    try {
      localStorage.setItem('flowscribe-panel-position', JSON.stringify(this.position));
    } catch (e) { /* ignore */ }
  }
}

// Global floating panel instance
let flowscribePanel = null;

function getOrCreatePanel() {
  if (!flowscribePanel) {
    flowscribePanel = new FloatingPanel();
  }
  return flowscribePanel;
}

class FlowScribeRecorder {
  constructor() {
    this.isRecording = false;
    this.isPaused = false;
    this.actions = [];
    this.iframes = new Map();
    this.actionId = 0;
    // Every page, tab and iframe has its own recorder, so a bare counter would repeat ids.
    this.actionIdPrefix = Math.random().toString(36).slice(2, 10);
    this.recordingIndicator = null;
    this.screenshots = new Map();
    this.init();
  }

  init() {
    this.setupMessageListener();
    this.setupIframeMonitoring();
    Logger.log('FlowScribe content script loaded');

    // Cleanup on page unload
    window.addEventListener('beforeunload', () => {
      this.cleanup();
    });

    // Check if we should be recording (e.g., after page navigation)
    this.checkRecordingState();
  }

  cleanup() {
    if (this.actionCounterInterval) {
      clearInterval(this.actionCounterInterval);
      this.actionCounterInterval = null;
    }
    this.removeEventListeners();
  }

  setupMessageListener() {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      switch (message.type) {
        case 'START_RECORDING':
          this.startRecording(message.isRestore);
          sendResponse({ success: true });
          break;
        case 'STOP_RECORDING':
          this.stopRecording();
          sendResponse({ success: true, actions: this.actions });
          break;
        case 'PAUSE_RECORDING':
          this.pauseRecording();
          sendResponse({ success: true });
          break;
        case 'RESUME_RECORDING':
          this.resumeRecording();
          sendResponse({ success: true });
          break;
        case 'GET_ACTIONS':
          sendResponse({ actions: this.actions });
          break;
        case 'CLEAR_ACTIONS':
          this.actions = [];
          sendResponse({ success: true });
          break;
        case 'SHOW_RECORDING_INDICATOR':
          this.showRecordingIndicator();
          sendResponse({ success: true });
          break;
        case 'HIDE_RECORDING_INDICATOR':
          this.hideRecordingIndicator();
          sendResponse({ success: true });
          break;
        case 'CAPTURE_SCREENSHOT':
          this.captureScreenshot()
            .then(screenshot => sendResponse({ success: true, screenshot }))
            .catch(error => sendResponse({ success: false, error: error.message }));
          return true;
        case 'START_ELEMENT_PICKER':
          this.startElementPicker();
          sendResponse({ success: true });
          break;
        case 'STOP_ELEMENT_PICKER':
          this.stopElementPicker();
          sendResponse({ success: true });
          break;
        case 'TOGGLE_PANEL':
          const panel = getOrCreatePanel();
          panel.toggle();
          sendResponse({ success: true });
          break;
      }
    });

    // Listen for messages from iframes
    window.addEventListener('message', (event) => {
      // Validate origin - only accept messages from iframes we're tracking
      const isValidOrigin = Array.from(this.iframes.values()).some(iframeInfo => {
        try {
          return iframeInfo.element && new URL(iframeInfo.element.src).origin === event.origin;
        } catch {
          return false;
        }
      });

      if (!isValidOrigin) {
        return; // Ignore messages from unknown origins
      }

      if (event.data.type === 'FLOWSCRIBE_IFRAME_ACTION' && this.isRecording) {
        this.recordIframeAction(event.data);
      }
    });
  }

  async checkRecordingState() {
    try {
      // Small delay to ensure background script is ready
      await new Promise(resolve => setTimeout(resolve, 100));
      
      const response = await chrome.runtime.sendMessage({
        type: 'CHECK_RECORDING_STATE'
      });
      
      if (response && response.isRecording) {
        Logger.log('🔄 Restoring recording state after navigation');
        this.startRecording(true);
      }
    } catch (error) {
      // Background script not ready yet, retry once
      setTimeout(async () => {
        try {
          const response = await chrome.runtime.sendMessage({
            type: 'CHECK_RECORDING_STATE'
          });
          
          if (response && response.isRecording) {
            Logger.log('🔄 Restoring recording state after retry');
            this.startRecording(true);
          }
        } catch (retryError) {
          // Extension context invalidated or not ready
          Logger.log('Recording state check failed:', retryError.message);
        }
      }, 500);
    }
  }

  setupIframeMonitoring() {
    // Disconnect any prior observer to avoid duplicate observers on re-init
    if (this.iframeObserver) {
      this.iframeObserver.disconnect();
    }
    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        mutation.addedNodes.forEach((node) => {
          if (node.nodeType === Node.ELEMENT_NODE) {
            const iframes = node.querySelectorAll ? node.querySelectorAll('iframe') : [];
            iframes.forEach((iframe) => this.handleNewIframe(iframe));
            if (node.tagName === 'IFRAME') {
              this.handleNewIframe(node);
            }
          }
        });
      });
    });
    this.iframeObserver = observer;

    observer.observe(document.body || document.documentElement, {
      childList: true,
      subtree: true
    });

    // Handle existing iframes
    document.querySelectorAll('iframe').forEach((iframe) => {
      this.handleNewIframe(iframe);
    });
  }

  handleNewIframe(iframe) {
    const iframeId = `iframe_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    
    this.iframes.set(iframeId, {
      element: iframe,
      src: iframe.src,
      id: iframe.id,
      accessible: false
    });

    // Try to inject recorder into iframe
    this.injectIframeRecorder(iframe, iframeId);
  }

  async injectIframeRecorder(iframe, iframeId) {
    try {
      // Wait for iframe to load
      if (iframe.contentDocument === null) {
        iframe.addEventListener('load', () => {
          this.injectIframeRecorder(iframe, iframeId);
        }, { once: true });
        return;
      }

      const iframeDoc = iframe.contentDocument;
      if (!iframeDoc) return;

      // Mark as accessible
      const iframeInfo = this.iframes.get(iframeId);
      if (iframeInfo) {
        iframeInfo.accessible = true;
      }

      // Inject recorder script (CSP compliant - using external file)
      const script = iframeDoc.createElement('script');
      script.src = chrome.runtime.getURL('iframe-recorder.js');
      script.type = 'text/javascript';
      script.async = true;
      
      // Add error handling for script loading
      script.onerror = () => {
        Logger.warn('Failed to load iframe-recorder.js, trying alternative approach');
        this.setupDirectEventListeners(iframe, iframeId);
      };
      
      script.onload = () => {
        Logger.log('FlowScribe iframe recorder loaded successfully');
      };
      
      (iframeDoc.head || iframeDoc.documentElement).appendChild(script);

    } catch (error) {
      Logger.warn('Cannot access iframe content (likely cross-origin):', error);
    }
  }

  // Fallback method for direct event listener setup (when external script fails)
  setupDirectEventListeners(iframe, iframeId) {
    try {
      const iframeDoc = iframe.contentDocument;
      if (!iframeDoc) return;

      const events = ['click', 'input', 'change', 'focus', 'blur', 'keydown'];
      
      events.forEach(eventType => {
        iframeDoc.addEventListener(eventType, (event) => {
          if (!this.isRecording) return;
          
          const target = event.target;
          if (!target) return;

          // Create action object
          const action = this.createActionFromEvent(event, target, iframe);
          action.iframe = {
            id: iframeId,
            src: iframe.src,
            title: iframeDoc.title
          };

          // Send to background script
          this.sendAction(action);
        }, true);
      });

      Logger.log('FlowScribe direct event listeners setup for iframe:', iframeId);
    } catch (error) {
      Logger.warn('Failed to setup direct event listeners:', error);
    }
  }


  async startRecording(isRestore = false) {
    if (this.isRecording) return;
    
    // If this is a restore after page reload, get existing actions from background
    if (isRestore) {
      try {
        Logger.log('🔄 Restoring recording state and existing actions...');
        const response = await chrome.runtime.sendMessage({ type: 'GET_SESSION_ACTIONS' });
        if (response && response.success && response.actions) {
          this.actions = response.actions;
          Logger.log(`✅ Restored ${this.actions.length} existing actions from session`);
        }
      } catch (error) {
        Logger.warn('Failed to restore actions:', error);
      }
    } else {
      this.actions = []; // a new recording must not carry over the previous one
    }
    
    this.isRecording = true;
    this.isPaused = false;
    Logger.log(`🎬 FlowScribe recording started${isRestore ? ' (restored)' : ''} - Total actions: ${this.actions.length}`);

    this.setupEventListeners();
    this.showRecordingIndicator();

    // Notify iframes to start recording
    this.iframes.forEach((iframeInfo, iframeId) => {
      if (iframeInfo.accessible && iframeInfo.element.contentWindow) {
        try {
          const targetOrigin = new URL(iframeInfo.element.src).origin;
          iframeInfo.element.contentWindow.postMessage({
            type: 'FLOWSCRIBE_IFRAME_START_RECORDING'
          }, targetOrigin);
        } catch (error) {
          Logger.warn('Failed to send start recording message to iframe:', error);
        }
      }
    });

    // Send initial status to background
    chrome.runtime.sendMessage({
      type: 'RECORDING_STARTED',
      isRestore,
      timestamp: Date.now(),
      url: window.location.href,
      existingActionCount: this.actions.length
    });
  }

  stopRecording() {
    if (!this.isRecording) return;

    this.isRecording = false;
    this.isPaused = false;
    this.removeEventListeners();
    this.hideRecordingIndicator();

    // Disconnect the iframe MutationObserver so it stops observing when not recording
    if (this.iframeObserver) {
      this.iframeObserver.disconnect();
      this.iframeObserver = null;
    }

    // Notify iframes to stop recording
    this.iframes.forEach((iframeInfo, iframeId) => {
      if (iframeInfo.accessible && iframeInfo.element.contentWindow) {
        try {
          const targetOrigin = new URL(iframeInfo.element.src).origin;
          iframeInfo.element.contentWindow.postMessage({
            type: 'FLOWSCRIBE_IFRAME_STOP_RECORDING'
          }, targetOrigin);
        } catch (error) {
          Logger.warn('Failed to send stop recording message to iframe:', error);
        }
      }
    });

    Logger.log(`🛑 FlowScribe recording stopped - Total actions recorded: ${this.actions.length}`);

    // Send stop status to background
    chrome.runtime.sendMessage({
      type: 'RECORDING_STOPPED',
      timestamp: Date.now(),
      totalActions: this.actions.length
    });
  }

  pauseRecording() {
    if (!this.isRecording) return;
    
    this.isRecording = false;
    this.isPaused = true;
    this.removeEventListeners();
    
    // Update recording indicator
    if (this.recordingIndicator && this.recordingIndicator.setPaused) {
      this.recordingIndicator.setPaused(true);
    }
    
    Logger.log('FlowScribe recording paused');
  }

  resumeRecording() {
    if (!this.isPaused) return;
    
    this.isRecording = true;
    this.isPaused = false;
    this.setupEventListeners();
    
    // Update recording indicator
    if (this.recordingIndicator && this.recordingIndicator.setPaused) {
      this.recordingIndicator.setPaused(false);
    }
    
    Logger.log('FlowScribe recording resumed');
  }

  setupEventListeners() {
    // focus/blur are intentionally NOT recorded — they add no value to a
    // generated test (click/fill imply focus) and only create noise.
    const events = ['click', 'input', 'change', 'keydown', 'submit'];

    this.eventListeners = {};
    
    events.forEach(eventType => {
      this.eventListeners[eventType] = (event) => this.recordAction(event);
      document.addEventListener(eventType, this.eventListeners[eventType], true);
    });
  }

  removeEventListeners() {
    if (!this.eventListeners) return;
    
    Object.keys(this.eventListeners).forEach(eventType => {
      document.removeEventListener(eventType, this.eventListeners[eventType], true);
    });
    
    this.eventListeners = null;
  }

  recordAction(event) {
    if (!this.isRecording) return;

    const target = event.target;
    if (!target) return;

    // Skip recording for certain elements
    if (this.shouldSkipElement(target)) return;

    // Only record meaningful keydowns. Printable characters and modifiers are
    // captured by the resulting `input` event, so recording every keystroke
    // just produces noise (and defeats input coalescing). Keep only real
    // navigation/submission keys.
    if (event.type === 'keydown') {
      const MEANINGFUL_KEYS = new Set([
        'Enter', 'Tab', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'
      ]);
      if (!MEANINGFUL_KEYS.has(event.key)) return;
    }

    const action = this.createAction(event, target);
    const enhancedAction = this.enhanceActionDetection(action, target, event);

    // Apply action deduplication and optimization
    const result = this.optimizeAction(enhancedAction);

    if (result === 'SKIP') return; // Action was filtered out entirely

    if (result === 'COALESCED') {
      // The last input was updated in place (e.g. successive keystrokes into
      // the same field). Send only that action: this page does not know about
      // deletions made in the panel or actions recorded in other tabs.
      chrome.runtime.sendMessage({
        type: 'ACTION_UPDATED',
        action: this.actions[this.actions.length - 1],
        url: window.location.href
      });
      return;
    }

    this.actions.push(result);

    Logger.log('✅ Action recorded with DOM data:', {
      type: result.type,
      totalActionsRecorded: this.actions.length
    });

    // Send individual action to background script immediately
    chrome.runtime.sendMessage({
      type: 'ACTION_RECORDED',
      action: result,
      sessionActions: this.actions.length,
      url: window.location.href
    });
  }

  optimizeAction(action) {
    // Deduplication and optimization logic
    const lastAction = this.actions[this.actions.length - 1];

    // Skip rapid duplicate clicks
    if (action.type === 'click' && lastAction?.type === 'click' &&
        this.isSameElement(action.element, lastAction.element) &&
        (action.timestamp - lastAction.timestamp) < 300) {
      return 'SKIP'; // duplicate click
    }

    // Optimize input actions - replace multiple fills with the final value
    if ((action.type === 'input' || action.type === 'change') &&
        lastAction && (lastAction.type === 'input' || lastAction.type === 'change') &&
        this.isSameElement(action.element, lastAction.element)) {

      // Leaving a field fires `change` with the value already recorded.
      if (action.value === lastAction.value) return 'SKIP';

      // Replace the last action instead of adding a new one
      this.actions[this.actions.length - 1] = {
        ...lastAction,
        type: action.type,
        value: action.value,
        timestamp: action.timestamp
      };
      return 'COALESCED';
    }

    // Skip redundant focus/blur events if they don't add value
    if ((action.type === 'focus' || action.type === 'blur') &&
        lastAction && this.isSameElement(action.element, lastAction.element)) {
      return 'SKIP';
    }

    return action;
  }

  isSameElement(element1, element2) {
    if (!element1 || !element2) return false;
    
    // Compare by best available identifier
    if (element1.id && element2.id) {
      return element1.id === element2.id;
    }
    
    if (element1.name && element2.name && element1.tagName === element2.tagName) {
      return element1.name === element2.name;
    }
    
    // Fallback to CSS selector comparison
    return element1.cssSelector === element2.cssSelector;
  }

  recordIframeAction(data) {
    if (!this.isRecording) return;
    
    this.actions.push(data.action);
    Logger.log('Iframe action recorded:', data.action);
  }

  shouldSkipElement(element) {
    const skipTags = ['SCRIPT', 'STYLE', 'META', 'LINK', 'TITLE'];
    if (skipTags.includes(element.tagName)) return true;

    // Never record interactions with FlowScribe's own injected UI (recording
    // indicator, floating panel, pill, element picker). Otherwise clicking our
    // own widgets shows up as recorded user actions.
    if (typeof element.closest === 'function') {
      if (element.closest(
        '#flowscribe-panel, #flowscribe-recording-indicator, .flowscribe-floating-indicator, ' +
        '.flowscribe-ignore, [class*="flowscribe-"], [class^="fsp-"], [id^="fsp-"], [id^="flowscribe-"]'
      )) {
        return true;
      }
    }

    return false;
  }

  isSensitiveField(el) {
    if (!el) return false;
    if (el.type === 'password') return true;
    const autocomplete = (el.autocomplete || '').toLowerCase();
    if (/password|cc-|credit|current-password|new-password/.test(autocomplete)) return true;
    const identifiers = [el.name, el.id, el.getAttribute && el.getAttribute('aria-label')]
      .filter(Boolean).join(' ').toLowerCase();
    return /pass|pwd|secret|token|otp|cvv|ssn|card|pin/.test(identifiers);
  }

  createAction(event, target) {
    const rect = target.getBoundingClientRect();
    const sensitive = this.isSensitiveField(target);

    const action = {
      id: `${this.actionIdPrefix}-${++this.actionId}`,
      type: event.type,
      timestamp: Date.now(),
      url: window.location.href,
      element: {
        tagName: target.tagName,
        id: target.id || '',
        className: getClassName(target),
        name: target.name || '',
        type: target.type || '',
        textContent: target.textContent ? target.textContent.substring(0, 100) : '',
        value: sensitive ? '***MASKED***' : (target.value || ''),
        placeholder: target.placeholder || '',
        xpath: this.generateXPath(target),
        cssSelector: this.generateCSSSelector(target),
        rect: {
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height
        }
      },
      coordinates: {
        x: event.clientX || 0,
        y: event.clientY || 0
      }
    };

    // Add specific data based on event type
    if (event.type === 'input' || event.type === 'change') {
      action.value = sensitive ? '***MASKED***' : target.value;
    }
    if (event.type === 'keydown') {
      action.key = event.key;
      action.keyCode = event.keyCode;
    }
    if (event.type === 'click') {
      action.clickType = event.detail === 2 ? 'double' : 'single';
    }

    return action;
  }

  generateXPath(element) {
    if (!element) return '';
    
    if (element.id) {
      return `//*[@id="${element.id}"]`;
    }
    
    let path = '';
    for (; element && element.nodeType === 1; element = element.parentNode) {
      let index = 1;
      for (let sibling = element.previousSibling; sibling; sibling = sibling.previousSibling) {
        if (sibling.nodeType === 1 && sibling.tagName === element.tagName) {
          index++;
        }
      }
      const tagName = element.tagName.toLowerCase();
      path = `/${tagName}[${index}]${path}`;
    }
    return path;
  }

  generateCSSSelector(element) {
    if (!element) return '';
    
    // Try to find the most stable selector
    const bestSelector = this.generateBestSelector(element);
    if (bestSelector) return bestSelector;
    
    // Fallback to smart CSS path generation (shorter and more stable)
    return this.generateSmartCSSPath(element);
  }

  generateBestSelector(element) {
    // Priority 1: ID (if not dynamic)
    if (element.id && !this.isDynamicValue(element.id)) {
      return `#${element.id}`;
    }

    // Priority 2: Test attributes
    const testAttributes = ['data-testid', 'data-test', 'data-cy', 'data-qa', 'data-automation'];
    for (const attr of testAttributes) {
      const value = element.getAttribute(attr);
      if (value && !this.isDynamicValue(value)) {
        return `[${attr}="${value}"]`;
      }
    }

    // Priority 3: Name attribute for form elements
    if (element.name && ['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(element.tagName)) {
      return `[name="${element.name}"]`;
    }

    // Priority 4: Type + placeholder for inputs
    if (element.tagName === 'INPUT' && element.type && element.placeholder) {
      return `input[type="${element.type}"][placeholder="${element.placeholder}"]`;
    }

    // Priority 5: Role + accessible name
    const role = element.getAttribute('role') || this.getImplicitRole(element);
    const accessibleName = this.getAccessibleName(element);
    if (role && accessibleName && !this.isDynamicValue(accessibleName)) {
      return `[role="${role}"][aria-label="${accessibleName}"]`;
    }

    // Priority 6: Stable class names (avoid generated ones)
    const stableClasses = this.getStableClasses(element);
    if (stableClasses.length > 0) {
      return `${element.tagName.toLowerCase()}.${stableClasses.join('.')}`;
    }

    return null; // No good selector found, use fallback
  }

  generateSmartCSSPath(element) {
    const path = [];
    let current = element;
    
    while (current && current.nodeType === 1) {
      let selector = current.tagName.toLowerCase();
      
      // Add stable attributes to make selector more unique
      if (current.id && !this.isDynamicValue(current.id)) {
        return `#${current.id}` + (path.length > 0 ? ` ${path.join(' ')}` : '');
      }
      
      // Add stable classes
      const stableClasses = this.getStableClasses(current);
      if (stableClasses.length > 0) {
        selector += `.${stableClasses.slice(0, 2).join('.')}`; // Limit to 2 classes max
      }
      
      // Add nth-child only if necessary for uniqueness
      const siblings = Array.from(current.parentNode?.children || [])
        .filter(el => el.tagName === current.tagName);
      if (siblings.length > 1) {
        const index = siblings.indexOf(current) + 1;
        selector += `:nth-of-type(${index})`;
      }
      
      path.unshift(selector);
      
      // Stop traversing up if we have a unique enough selector
      if (path.length >= 3) break;
      
      current = current.parentNode;
    }
    
    return path.join(' > ');
  }

  isDynamicValue(value) {
    // Check if value looks dynamically generated
    const dynamicPatterns = [
      /^[0-9a-f]{8,}$/i,           // Long hex strings
      /^\d{10,}$/,                 // Long numbers (timestamps)
      /^[a-z0-9]{20,}$/i,          // Long random strings
      /^uuid-/i,                   // UUID patterns
      /^temp-/i,                   // Temporary IDs
      /^generated-/i,              // Generated IDs
      /-([\d]+)$/,                 // Ending with numbers
    ];
    
    return dynamicPatterns.some(pattern => pattern.test(value));
  }

  getStableClasses(element) {
    const classes = getClassName(element).split(/\s+/).filter(cls => cls);
    const unstablePatterns = [
      /^[a-z0-9]{6,}$/i,          // Generated class names (CSS modules)
      /^style__/i,                // Styled components
      /^css-[a-z0-9]+$/i,         // CSS-in-JS
      /^sc-[a-z0-9]+$/i,          // Styled components
      /^ant-\d/,                  // Ant Design with numbers
      /makeStyles/i,              // Material-UI
    ];
    
    return classes.filter(cls => 
      !unstablePatterns.some(pattern => pattern.test(cls)) &&
      cls.length < 50 // Avoid very long class names
    );
  }

  getImplicitRole(element) {
    const tagRoleMap = {
      'BUTTON': 'button',
      'A': 'link',
      'INPUT': element.type === 'button' || element.type === 'submit' ? 'button' : 'textbox',
      'TEXTAREA': 'textbox',
      'SELECT': 'combobox',
      'H1': 'heading',
      'H2': 'heading',
      'H3': 'heading',
      'H4': 'heading',
      'H5': 'heading',
      'H6': 'heading'
    };
    
    return tagRoleMap[element.tagName] || null;
  }

  getAccessibleName(element) {
    // Try different ways to get accessible name
    return element.getAttribute('aria-label') ||
           element.getAttribute('aria-labelledby') ||
           element.getAttribute('title') ||
           element.getAttribute('alt') ||
           (element.textContent && element.textContent.trim().substring(0, 50)) ||
           element.getAttribute('placeholder');
  }

  showRecordingIndicator() {
    if (this.recordingIndicator) return;

    // Create new draggable recording indicator
    this.recordingIndicator = new RecordingIndicator();
    this.recordingIndicator.create();

    // Update action counter periodically
    this.actionCounterInterval = setInterval(() => {
      if (this.recordingIndicator) {
        this.recordingIndicator.updateActionCount(this.actions.length);
      }
    }, 500);

    // Handle window resize
    this.resizeHandler = () => {
      if (this.recordingIndicator) {
        this.recordingIndicator.handleResize();
      }
    };
    window.addEventListener('resize', this.resizeHandler);
  }

  hideRecordingIndicator() {
    if (this.recordingIndicator) {
      this.recordingIndicator.remove();
      this.recordingIndicator = null;
    }

    if (this.actionCounterInterval) {
      clearInterval(this.actionCounterInterval);
      this.actionCounterInterval = null;
    }

    if (this.resizeHandler) {
      window.removeEventListener('resize', this.resizeHandler);
      this.resizeHandler = null;
    }
  }

  showRestoreNotification() {
    // Create a temporary notification
    const notification = document.createElement('div');
    notification.style.cssText = `
      position: fixed;
      top: 80px;
      right: 16px;
      background: #1a1b26;
      color: #dbe1f8;
      padding: 8px 16px;
      border: 1px solid #737aa2;
      border-radius: 8px;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      font-size: 14px;
      font-weight: 600;
      line-height: 1.5;
      box-shadow: 0 8px 24px rgba(28, 32, 72, 0.24);
      z-index: 2147483647;
    `;
    
    const text = document.createElement('span');
    text.textContent = 'Recording continues on this page';
    notification.setAttribute('role', 'status');
    
    notification.appendChild(text);

    // Safe append - check if body exists
    const bodyTarget = document.body || document.documentElement;
    if (!bodyTarget) {
      Logger.warn('FlowScribe: Cannot show notification - no document body available');
      return;
    }
    bodyTarget.appendChild(notification);

    // Remove notification after 3 seconds
    setTimeout(() => notification.remove(), 3000);
  }

  async captureScreenshot() {
    try {
      // Request screenshot from background script
      return new Promise((resolve, reject) => {
        chrome.runtime.sendMessage({
          type: 'CAPTURE_SCREENSHOT',
          options: { format: 'png', quality: 90 }
        }, (response) => {
          if (response.success) {
            resolve(response.screenshot);
          } else {
            reject(new Error(response.error));
          }
        });
      });
    } catch (error) {
      Logger.error('Screenshot capture failed:', error);
      throw error;
    }
  }

  recordActionWithScreenshot(action) {
    // Capture screenshot for important actions
    const importantActions = ['click', 'submit', 'navigation'];
    
    if (importantActions.includes(action.type)) {
      this.captureScreenshot()
        .then(screenshot => {
          action.screenshot = screenshot;
          this.screenshots.set(action.id, screenshot);
        })
        .catch(error => {
          Logger.warn('Failed to capture screenshot for action:', error);
        });
    }

    this.actions.push(action);
    return action;
  }

  enhanceActionDetection(action, target, event) {
    // Enhanced action detection with comprehensive context for AI locator generation
    const enhanced = { ...action };

    // Comprehensive element attributes for intelligent locator generation
    if (target.hasAttributes()) {
      enhanced.element.attributes = {};
      const sensitive = this.isSensitiveField(target);
      for (let attr of target.attributes) {
        enhanced.element.attributes[attr.name] =
          (sensitive && attr.name === 'value') ? '***MASKED***' : attr.value;
      }
      
      // Identify test-specific attributes for highest priority locators
      enhanced.element.testAttributes = this.extractTestAttributes(target);
      enhanced.element.semanticAttributes = this.extractSemanticAttributes(target);
    }

    // Enhanced form context for comprehensive form testing
    if (target.form) {
      enhanced.formContext = {
        id: target.form.id,
        name: target.form.name,
        action: target.form.action,
        method: target.form.method,
        enctype: target.form.enctype,
        fieldCount: target.form.elements.length,
        formFields: this.analyzeFormFields(target.form)
      };
    }

    // Enhanced parent context for intelligent relative locators
    enhanced.parentContext = this.buildParentContext(target);

    // Comprehensive accessibility information
    enhanced.accessibility = this.extractAccessibilityInfo(target);

    // Sibling context for better uniqueness
    enhanced.siblingContext = this.analyzeSiblingElements(target);

    // Element visibility and interaction state
    enhanced.elementState = {
      isVisible: this.isElementVisible(target),
      isEnabled: !target.disabled,
      isRequired: target.required || false,
      isReadOnly: target.readOnly || false,
      computedRole: this.getComputedRole(target),
      interactable: this.isElementInteractable(target)
    };

    // Page context for better test generation
    enhanced.pageContext = {
      title: document.title,
      url: window.location.href,
      pathname: window.location.pathname,
      hasFrames: window.frames.length > 0,
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight
      }
    };

    // Locator suggestions based on element analysis
    enhanced.suggestedLocators = this.generateLocatorSuggestions(target);

    return enhanced;
  }

  /**
   * Extract test-specific attributes (highest priority for locators)
   */
  extractTestAttributes(element) {
    const testAttributes = {};
    const testAttrNames = ['data-testid', 'data-test', 'data-cy', 'data-qa', 'data-automation', 'data-test-id'];
    
    testAttrNames.forEach(attr => {
      const value = element.getAttribute(attr);
      if (value) {
        testAttributes[attr] = value;
      }
    });
    
    return testAttributes;
  }

  /**
   * Extract semantic attributes useful for locators
   */
  extractSemanticAttributes(element) {
    const semanticAttrs = {};
    const semanticAttrNames = [
      'id', 'name', 'class', 'role', 'type', 'aria-label', 'aria-labelledby', 
      'aria-describedby', 'title', 'alt', 'placeholder', 'href', 'value'
    ];
    
    semanticAttrNames.forEach(attr => {
      const value = element.getAttribute(attr);
      if (value) {
        semanticAttrs[attr] = value;
      }
    });
    
    return semanticAttrs;
  }

  /**
   * Analyze form fields for comprehensive form testing
   */
  analyzeFormFields(form) {
    const fields = [];
    const formElements = form.elements;
    
    for (let i = 0; i < formElements.length; i++) {
      const field = formElements[i];
      fields.push({
        name: field.name,
        type: field.type,
        tagName: field.tagName,
        required: field.required,
        disabled: field.disabled,
        id: field.id,
        placeholder: field.placeholder,
        value: field.type === 'password' ? '[HIDDEN]' : field.value
      });
    }
    
    return fields;
  }

  /**
   * Build comprehensive parent context
   */
  buildParentContext(element) {
    const parents = [];
    let current = element.parentElement;
    let depth = 0;
    
    // Traverse up to 3 levels of parents
    while (current && depth < 3) {
      parents.push({
        tagName: current.tagName,
        id: current.id,
        className: getClassName(current),
        role: current.getAttribute('role'),
        depth: depth + 1
      });
      current = current.parentElement;
      depth++;
    }
    
    return {
      immediate: parents[0] || null,
      hierarchy: parents,
      hasSemanticParent: parents.some(p => 
        ['FORM', 'NAV', 'HEADER', 'FOOTER', 'MAIN', 'SECTION', 'ARTICLE'].includes(p.tagName)
      )
    };
  }

  /**
   * Extract comprehensive accessibility information
   */
  extractAccessibilityInfo(element) {
    return {
      label: element.getAttribute('aria-label'),
      labelledBy: element.getAttribute('aria-labelledby'),
      describedBy: element.getAttribute('aria-describedby'),
      role: element.getAttribute('role'),
      computedRole: this.getComputedRole(element),
      expanded: element.getAttribute('aria-expanded'),
      selected: element.getAttribute('aria-selected'),
      checked: element.getAttribute('aria-checked'),
      disabled: element.getAttribute('aria-disabled'),
      hidden: element.getAttribute('aria-hidden'),
      live: element.getAttribute('aria-live'),
      owns: element.getAttribute('aria-owns'),
      controls: element.getAttribute('aria-controls'),
      hasPopup: element.getAttribute('aria-haspopup')
    };
  }

  /**
   * Analyze sibling elements for context
   */
  analyzeSiblingElements(element) {
    const siblings = Array.from(element.parentElement?.children || []);
    const elementIndex = siblings.indexOf(element);
    
    return {
      totalSiblings: siblings.length,
      position: elementIndex + 1,
      isFirst: elementIndex === 0,
      isLast: elementIndex === siblings.length - 1,
      sameTagSiblings: siblings.filter(s => s.tagName === element.tagName).length,
      positionAmongSameTag: siblings.filter((s, i) => 
        s.tagName === element.tagName && i <= elementIndex).length
    };
  }

  /**
   * Check if element is visible
   */
  isElementVisible(element) {
    const rect = element.getBoundingClientRect();
    const style = window.getComputedStyle(element);
    
    return rect.width > 0 && 
           rect.height > 0 && 
           style.visibility !== 'hidden' && 
           style.display !== 'none' &&
           parseFloat(style.opacity) > 0;
  }

  /**
   * Get computed ARIA role
   */
  getComputedRole(element) {
    // Return explicit role or implicit role based on element type
    const explicitRole = element.getAttribute('role');
    if (explicitRole) return explicitRole;
    
    const tagName = element.tagName.toLowerCase();
    const type = element.type?.toLowerCase();
    
    // Common implicit roles
    const implicitRoles = {
      'button': 'button',
      'a': element.href ? 'link' : null,
      'input': {
        'button': 'button',
        'submit': 'button',
        'reset': 'button',
        'checkbox': 'checkbox',
        'radio': 'radio',
        'text': 'textbox',
        'email': 'textbox',
        'password': 'textbox',
        'search': 'searchbox'
      }[type] || 'textbox',
      'textarea': 'textbox',
      'select': 'combobox',
      'nav': 'navigation',
      'main': 'main',
      'header': 'banner',
      'footer': 'contentinfo',
      'section': 'region',
      'article': 'article',
      'form': 'form',
      'table': 'table',
      'ul': 'list',
      'ol': 'list',
      'li': 'listitem'
    };
    
    return implicitRoles[tagName] || null;
  }

  /**
   * Check if element is interactable
   */
  isElementInteractable(element) {
    return !element.disabled && 
           this.isElementVisible(element) &&
           element.offsetParent !== null;
  }

  /**
   * Generate intelligent locator suggestions based on element analysis
   */
  generateLocatorSuggestions(element) {
    const suggestions = [];
    
    // Priority 1: Test attributes
    const testAttrs = this.extractTestAttributes(element);
    Object.entries(testAttrs).forEach(([attr, value]) => {
      suggestions.push({
        type: 'test-attribute',
        selector: `[${attr}="${value}"]`,
        priority: 100,
        stability: 95,
        reasoning: `Test attribute ${attr} provides highest stability`
      });
    });
    
    // Priority 2: Unique ID (if semantic)
    if (element.id && !element.id.match(/^(generated|auto|temp|uid|[0-9]+)/i)) {
      suggestions.push({
        type: 'unique-id',
        selector: `#${element.id}`,
        priority: 90,
        stability: 90,
        reasoning: 'Semantic ID provides good stability'
      });
    }
    
    // Priority 3: ARIA label
    const ariaLabel = element.getAttribute('aria-label');
    if (ariaLabel) {
      suggestions.push({
        type: 'aria-label',
        selector: `[aria-label="${ariaLabel}"]`,
        priority: 85,
        stability: 85,
        reasoning: 'ARIA label provides semantic meaning and stability'
      });
    }
    
    // Priority 4: Name attribute for form elements
    if (element.name && ['INPUT', 'SELECT', 'TEXTAREA'].includes(element.tagName)) {
      suggestions.push({
        type: 'name-attribute',
        selector: `[name="${element.name}"]`,
        priority: 80,
        stability: 80,
        reasoning: 'Name attribute is stable for form elements'
      });
    }
    
    // Priority 5: Text content for clickable elements
    if (element.textContent && 
        ['BUTTON', 'A', 'SPAN', 'DIV'].includes(element.tagName) &&
        element.textContent.trim().length > 0 && 
        element.textContent.trim().length < 50) {
      const text = element.textContent.trim();
      suggestions.push({
        type: 'text-content',
        selector: `text="${text}"`,
        priority: 70,
        stability: 65,
        reasoning: 'Text content provides user-visible identification'
      });
    }
    
    // Priority 6: Attribute combination for uniqueness
    const stableAttrs = Object.entries(element.attributes || {})
      .filter(([key, value]) => 
        !key.includes('class') && 
        !key.includes('style') && 
        value && 
        value.length < 50)
      .slice(0, 2);
    
    if (stableAttrs.length > 1) {
      const selector = stableAttrs.map(([key, value]) => `[${key}="${value}"]`).join('');
      suggestions.push({
        type: 'attribute-combination',
        selector: selector,
        priority: 75,
        stability: 70,
        reasoning: 'Multiple stable attributes increase uniqueness'
      });
    }
    
    return suggestions.sort((a, b) => b.priority - a.priority).slice(0, 5);
  }

  // ===== Element Picker for Assertion Builder =====

  /**
   * Start element picker mode
   * Creates an overlay and allows user to click any element
   */
  startElementPicker() {
    if (this.isPickerActive) return;

    this.isPickerActive = true;
    this.pickerOverlay = null;
    this.highlightedElement = null;

    // Inject picker styles
    this.injectPickerStyles();

    // Create picker overlay/indicator
    this.createPickerIndicator();

    // Add event listeners
    this.pickerMouseMoveHandler = this.handlePickerMouseMove.bind(this);
    this.pickerClickHandler = this.handlePickerClick.bind(this);
    this.pickerKeyHandler = this.handlePickerKeyPress.bind(this);

    document.addEventListener('mousemove', this.pickerMouseMoveHandler, true);
    document.addEventListener('click', this.pickerClickHandler, true);
    document.addEventListener('keydown', this.pickerKeyHandler, true);

    Logger.log('🎯 Element picker started');
  }

  /**
   * Stop element picker mode
   */
  stopElementPicker() {
    if (!this.isPickerActive) return;

    this.isPickerActive = false;

    // Remove event listeners
    document.removeEventListener('mousemove', this.pickerMouseMoveHandler, true);
    document.removeEventListener('click', this.pickerClickHandler, true);
    document.removeEventListener('keydown', this.pickerKeyHandler, true);

    // Remove highlight
    this.removePickerHighlight();

    // Remove indicator
    this.removePickerIndicator();

    // Remove styles
    const styles = document.getElementById('flowscribe-picker-styles');
    if (styles) styles.remove();

    Logger.log('🎯 Element picker stopped');
  }

  /**
   * Inject CSS styles for element picker
   */
  injectPickerStyles() {
    if (document.getElementById('flowscribe-picker-styles')) return;

    const style = document.createElement('style');
    style.id = 'flowscribe-picker-styles';
    style.textContent = `
      .flowscribe-picker-highlight {
        outline: 2px solid #2f5bc7 !important;
        outline-offset: 2px !important;
        background-color: rgba(47, 91, 199, 0.12) !important;
        cursor: crosshair !important;
      }

      .flowscribe-picker-indicator {
        position: fixed;
        top: 16px;
        left: 50%;
        transform: translateX(-50%);
        z-index: 2147483647;
        box-sizing: border-box;
        max-width: calc(100vw - 32px);
        background: #1a1b26;
        color: #dbe1f8;
        padding: 8px 16px;
        border: 1px solid #737aa2;
        border-radius: 8px;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        font-size: 14px;
        font-weight: 500;
        line-height: 1.5;
        box-shadow: 0 8px 24px rgba(28, 32, 72, 0.24);
      }

      .flowscribe-picker-tooltip {
        position: fixed;
        z-index: 2147483646;
        background: #1a1b26;
        color: #dbe1f8;
        padding: 8px 12px;
        border: 1px solid #737aa2;
        border-radius: 8px;
        font-family: 'SF Mono', 'Cascadia Code', Menlo, Consolas, monospace;
        font-size: 12px;
        line-height: 1.5;
        max-width: 400px;
        word-wrap: break-word;
        pointer-events: none;
      }
    `;
    document.head.appendChild(style);
  }

  /**
   * Create picker indicator at top of page
   */
  createPickerIndicator() {
    this.pickerIndicator = document.createElement('div');
    this.pickerIndicator.className = 'flowscribe-picker-indicator';
    this.pickerIndicator.innerHTML = `
      <span>Click an element to select it. Press Esc to cancel.</span>
    `;
    document.body.appendChild(this.pickerIndicator);

    // Create tooltip for selector preview
    this.pickerTooltip = document.createElement('div');
    this.pickerTooltip.className = 'flowscribe-picker-tooltip';
    this.pickerTooltip.style.display = 'none';
    document.body.appendChild(this.pickerTooltip);
  }

  /**
   * Remove picker indicator
   */
  removePickerIndicator() {
    if (this.pickerIndicator) {
      this.pickerIndicator.remove();
      this.pickerIndicator = null;
    }
    if (this.pickerTooltip) {
      this.pickerTooltip.remove();
      this.pickerTooltip = null;
    }
  }

  /**
   * Handle mouse move during picker mode
   */
  handlePickerMouseMove(event) {
    if (!this.isPickerActive) return;

    const element = event.target;

    // Skip our own UI elements
    if (element.closest('.flowscribe-picker-indicator') ||
        element.closest('.flowscribe-picker-tooltip') ||
        element.closest('#flowscribe-recording-indicator')) {
      return;
    }

    // Update highlight
    if (this.highlightedElement !== element) {
      this.removePickerHighlight();
      this.highlightedElement = element;
      element.classList.add('flowscribe-picker-highlight');

      // Update tooltip with selector preview
      this.updatePickerTooltip(element, event);
    } else {
      // Just update tooltip position
      this.updateTooltipPosition(event);
    }
  }

  /**
   * Update picker tooltip with element info
   */
  updatePickerTooltip(element, event) {
    if (!this.pickerTooltip) return;

    const selector = this.generateCSSSelector(element);
    const tagName = element.tagName.toLowerCase();
    const id = element.id ? `#${element.id}` : '';
    const classes = getClassName(element).split(/\s+/).filter(c => c).slice(0, 2).map(c => `.${c}`).join('');

    this.pickerTooltip.innerHTML = `
      <div>&lt;${tagName}${id}${classes}&gt;</div>
      <div style="color: #969dc0; margin-top: 4px;">${selector.substring(0, 60)}${selector.length > 60 ? '...' : ''}</div>
    `;
    this.pickerTooltip.style.display = 'block';
    this.updateTooltipPosition(event);
  }

  /**
   * Update tooltip position
   */
  updateTooltipPosition(event) {
    if (!this.pickerTooltip) return;

    const x = event.clientX + 15;
    const y = event.clientY + 15;

    // Keep tooltip in viewport
    const tooltipRect = this.pickerTooltip.getBoundingClientRect();
    const maxX = window.innerWidth - tooltipRect.width - 20;
    const maxY = window.innerHeight - tooltipRect.height - 20;

    this.pickerTooltip.style.left = Math.min(x, maxX) + 'px';
    this.pickerTooltip.style.top = Math.min(y, maxY) + 'px';
  }

  /**
   * Remove picker highlight from element
   */
  removePickerHighlight() {
    if (this.highlightedElement) {
      this.highlightedElement.classList.remove('flowscribe-picker-highlight');
      this.highlightedElement = null;
    }
    if (this.pickerTooltip) {
      this.pickerTooltip.style.display = 'none';
    }
  }

  /**
   * Handle click during picker mode
   */
  handlePickerClick(event) {
    if (!this.isPickerActive) return;

    const element = event.target;

    // Skip our own UI elements
    if (element.closest('.flowscribe-picker-indicator') ||
        element.closest('.flowscribe-picker-tooltip') ||
        element.closest('#flowscribe-recording-indicator')) {
      return;
    }

    // Prevent default action and propagation
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    // Extract element data
    const elementData = this.extractPickedElementData(element);

    // Store in chrome.storage for popup to retrieve
    chrome.storage.local.set({
      pickedElement: elementData,
      pickedElementTimestamp: Date.now()
    }, () => {
      Logger.log('🎯 Element picked and stored:', elementData);
    });

    // Also send message to background (for any listeners)
    chrome.runtime.sendMessage({
      type: 'ELEMENT_PICKED',
      data: elementData
    }).catch(() => {
      // Popup might be closed, that's okay - data is in storage
    });

    // Stop picker mode
    this.stopElementPicker();

    // Show brief confirmation
    this.showPickerConfirmation(element);
  }

  /**
   * Handle key press during picker mode
   */
  handlePickerKeyPress(event) {
    if (!this.isPickerActive) return;

    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.stopElementPicker();

      // Clear any stored picked element
      chrome.storage.local.remove(['pickedElement', 'pickedElementTimestamp']);
    }
  }

  /**
   * Extract comprehensive data from picked element
   */
  extractPickedElementData(element) {
    const testAttrs = this.extractTestAttributes(element);
    const cssSelector = this.generateCSSSelector(element);
    const xpath = this.generateXPath(element);

    return {
      tagName: element.tagName,
      id: element.id || null,
      className: getClassName(element) || null,
      name: element.name || null,
      type: element.type || null,
      textContent: element.textContent?.trim().substring(0, 200) || null,
      value: this.isSensitiveField(element) ? '***MASKED***' : (element.value || null),
      placeholder: element.placeholder || null,
      href: element.href || null,
      src: element.src || null,
      cssSelector: cssSelector,
      xpath: xpath,
      testId: testAttrs['data-testid'] || testAttrs['data-test'] || testAttrs['data-cy'] || null,
      ariaLabel: element.getAttribute('aria-label') || null,
      role: element.getAttribute('role') || null,
      attributes: this.extractAttributes(element),
      rect: {
        top: element.getBoundingClientRect().top,
        left: element.getBoundingClientRect().left,
        width: element.getBoundingClientRect().width,
        height: element.getBoundingClientRect().height
      },
      locatorSuggestions: this.generateLocatorSuggestions(element)
    };
  }

  /**
   * Extract relevant attributes from element
   */
  extractAttributes(element) {
    const attrs = {};
    const relevantAttrs = [
      'data-testid', 'data-test', 'data-cy', 'data-qa',
      'aria-label', 'aria-describedby', 'aria-labelledby',
      'role', 'name', 'type', 'placeholder', 'title', 'alt',
      'href', 'src', 'action', 'method', 'for'
    ];

    relevantAttrs.forEach(attr => {
      const value = element.getAttribute(attr);
      if (value) attrs[attr] = value;
    });

    return attrs;
  }

  /**
   * Show brief confirmation that element was picked
   */
  showPickerConfirmation(element) {
    const confirmation = document.createElement('div');
    confirmation.setAttribute('role', 'status');
    confirmation.style.cssText = `
      position: fixed;
      top: 16px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 2147483647;
      background: #1a1b26;
      color: #dbe1f8;
      padding: 8px 16px;
      border: 1px solid #737aa2;
      border-radius: 8px;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      font-size: 14px;
      font-weight: 500;
      line-height: 1.5;
      box-shadow: 0 8px 24px rgba(28, 32, 72, 0.24);
    `;
    confirmation.textContent = 'Element selected. Open FlowScribe to choose what to check.';

    document.body.appendChild(confirmation);

    setTimeout(() => {
      confirmation.remove();
    }, 2000);
  }
}

// Initialize the recorder
if (typeof window !== 'undefined') {
  window.flowScribeRecorder = new FlowScribeRecorder();
}