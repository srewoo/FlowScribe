/**
 * Floating Panel - Persistent in-page UI
 * Three modes: minimized (pill), normal (420px), maximized (800px)
 */
import { addStyles, PANEL_STYLES } from './overlay-styles.js';
export class FloatingPanel {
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
    addStyles('flowscribe-panel-styles', PANEL_STYLES);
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

let panel = null;

/** One panel per page, shared by the toolbar button and the recording pill. */
export function getOrCreatePanel() {
  panel ??= new FloatingPanel();
  return panel;
}
