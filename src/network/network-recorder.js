/**
 * network-recorder.js: notes which requests changed data while recording, so
 * the script can check that the same calls still succeed. Only the method, URL
 * and status are kept: no headers, cookies or bodies.
 */

const READ_ONLY = new Set(['GET', 'HEAD', 'OPTIONS']);
const TRACKING = /analytics|telemetry|\/(track|collect|beacon|metrics|logs?|events?|rum)\b|sentry|segment\.|mixpanel|datadog|hotjar|doubleclick|facebook/i;
const FILTER = { urls: ['http://*/*', 'https://*/*'], types: ['xmlhttprequest'] };

/** Requests worth checking: they change data and belong to the site itself. */
export function isWorthChecking({ method, url, initiator }) {
  if (READ_ONLY.has(method) || TRACKING.test(url)) return false;
  if (!initiator || initiator === 'null') return true;
  const site = (address) => new URL(address).hostname.split('.').slice(-2).join('.');
  return site(url) === site(initiator);
}

export class NetworkRecorder {
  /** @param {(request: {method, url, statusCode, timestamp, tabId}) => void} onRequest */
  constructor(onRequest) {
    this.onCompleted = (details) => {
      if (details.tabId < 0 || !isWorthChecking(details)) return;
      onRequest({
        method: details.method,
        url: details.url,
        statusCode: details.statusCode,
        // When the request was sent, so it can be matched to the step before it.
        timestamp: this.startedAt.get(details.requestId) ?? Date.now(),
        tabId: details.tabId
      });
      this.startedAt.delete(details.requestId);
    };
    this.onStart = (details) => {
      if (this.startedAt.size > 500) this.startedAt.clear();
      if (!READ_ONLY.has(details.method)) this.startedAt.set(details.requestId, Date.now());
    };
    this.startedAt = new Map();
    this.isActive = false;
  }

  start() {
    if (this.isActive || !chrome.webRequest?.onCompleted) return;
    this.isActive = true;
    chrome.webRequest.onBeforeRequest.addListener(this.onStart, FILTER);
    chrome.webRequest.onCompleted.addListener(this.onCompleted, FILTER);
  }

  stop() {
    if (!this.isActive) return;
    this.isActive = false;
    chrome.webRequest.onBeforeRequest.removeListener(this.onStart);
    chrome.webRequest.onCompleted.removeListener(this.onCompleted);
    this.startedAt.clear();
  }
}
