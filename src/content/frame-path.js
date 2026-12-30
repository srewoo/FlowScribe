/**
 * frame-path.js: CSS path from the top page to this frame. A cross-origin
 * frame cannot see its own <iframe>, so each frame asks its parent's recorder.
 */
import { uniqueCss } from './locators.js';

const ASK = 'flowscribe:frame-path?';
const ANSWER = 'flowscribe:frame-path';
const isTop = window.top === window;
let pending = null;

function askParent() {
  return new Promise((resolve) => {
    const id = crypto.randomUUID();
    let tries = 0;
    const onAnswer = (event) => {
      if (event.source !== window.parent || event.data?.type !== ANSWER || event.data.id !== id) return;
      const { path } = event.data;
      if (!Array.isArray(path) || !path.every(css => typeof css === 'string')) return;
      finish(path);
    };
    const finish = (path) => {
      clearInterval(timer);
      window.removeEventListener('message', onAnswer);
      resolve(path);
    };
    const ask = () => {
      if (++tries > 10) finish(null);
      else window.parent.postMessage({ type: ASK, id }, '*');
    };
    window.addEventListener('message', onAnswer);
    const timer = setInterval(ask, 200);
    ask();
  });
}

/** [] for the top page, null when the parent did not answer. */
export function getFramePath() {
  if (isTop) return Promise.resolve([]);
  pending ??= askParent();
  return pending;
}

export function answerFramePathRequests() {
  window.addEventListener('message', async (event) => {
    if (event.data?.type !== ASK || typeof event.data.id !== 'string') return;
    const iframe = Array.from(document.querySelectorAll('iframe, frame')).find(el => el.contentWindow === event.source);
    const own = iframe && await getFramePath();
    if (own) event.source.postMessage({ type: ANSWER, id: event.data.id, path: [...own, uniqueCss(iframe)] }, '*');
  });
}
