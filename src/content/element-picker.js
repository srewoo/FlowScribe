/**
 * element-picker.js: lets the user click any element on the page to build an
 * assertion for it.
 */
import { eventElement, isSensitive } from './element-info.js';
import { TEST_ATTRIBUTES, uniqueCss } from './locators.js';
import { addStyles, PICKER_STYLES } from './overlay-styles.js';

/** What the panel's assertion form needs to know about the picked element. */
function describePicked(element) {
  const attribute = TEST_ATTRIBUTES.find(name => element.getAttribute(name));
  return {
    tagName: element.tagName,
    id: element.id || null,
    textContent: element.textContent?.trim().substring(0, 200) || null,
    value: isSensitive(element) ? '***MASKED***' : (element.value || null),
    href: element.href || null,
    placeholder: element.placeholder || null,
    cssSelector: uniqueCss(element),
    testId: ['data-testid', 'data-test', 'data-cy'].includes(attribute) ? element.getAttribute(attribute) : null,
    role: element.getAttribute('role') || null
  };
}

export class ElementPicker {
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

  }

  /**
   * Inject CSS styles for element picker
   */
  injectPickerStyles() {
    addStyles('flowscribe-picker-styles', PICKER_STYLES);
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

    const element = eventElement(event);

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

    const selector = uniqueCss(element);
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

    const element = eventElement(event);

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

    // Extract element data, without our own highlight class on the element
    this.removePickerHighlight();
    const elementData = describePicked(element);

    // Store in chrome.storage for popup to retrieve
    chrome.storage.local.set({
      pickedElement: elementData,
      pickedElementTimestamp: Date.now()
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
