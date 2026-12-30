/** overlay-styles.js: styles for what the recorder draws on the page. */

/** Adds a style sheet once. */
export function addStyles(id, css) {
  if (document.getElementById(id)) return;
  const style = Object.assign(document.createElement('style'), { id, textContent: css });
  (document.head || document.documentElement).append(style);
}

export const PANEL_STYLES = `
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

export const PICKER_STYLES = `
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

export const INDICATOR_STYLES = `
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
