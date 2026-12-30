/**
 * dialog-hook.js: runs in the page itself, only while recording or replaying.
 * alert(), confirm() and prompt() cannot be seen from the extension's side.
 * During replay `window.__flowscribeAnswers` lists the recorded answers, so
 * nothing blocks; a dialog that was not recorded opens normally.
 */
(() => {
  if (window.__flowscribeDialogs) return;
  Object.defineProperty(window, '__flowscribeDialogs', { value: true });
  for (const kind of ['alert', 'confirm', 'prompt']) {
    const native = window[kind];
    window[kind] = function (message, ...rest) {
      const answer = window.__flowscribeAnswers?.shift();
      if (answer) {
        if (kind === 'alert') return undefined;
        if (kind === 'confirm') return answer.accepted;
        return answer.accepted ? answer.text : null;
      }
      const result = native.call(window, message, ...rest);
      const accepted = kind === 'alert' || (kind === 'confirm' ? result : result !== null);
      document.dispatchEvent(new CustomEvent('flowscribe-dialog', {
        detail: JSON.stringify({ kind, message: String(message ?? ''), accepted, text: kind === 'prompt' ? result ?? '' : '' })
      }));
      return result;
    };
  }
})();
