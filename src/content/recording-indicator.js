/**
 * Draggable Floating Recording Indicator
 * Shows a pill-shaped indicator when recording is active
 */

import { getOrCreatePanel } from './floating-panel.js';
import { addStyles, INDICATOR_STYLES } from './overlay-styles.js';

export class RecordingIndicator {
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
      console.warn('FlowScribe: Cannot create indicator - no document body available');
    }
  }

  /**
   * Inject CSS styles for the indicator
   */
  injectStyles() {
    addStyles('flowscribe-indicator-styles', INDICATOR_STYLES);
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
      console.warn('Failed to load indicator position:', e);
    }

    // Bottom-left: carts, menus and chat buttons sit in the other corners.
    return { x: 20, y: Math.max(0, window.innerHeight - 60) };
  }

  /**
   * Save position to localStorage
   */
  savePosition() {
    try {
      localStorage.setItem('flowscribe-indicator-position', JSON.stringify(this.position));
    } catch (e) {
      console.warn('Failed to save indicator position:', e);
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
