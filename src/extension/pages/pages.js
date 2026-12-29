// Shared by the help and privacy pages. Inline handlers are blocked by the
// extension's content security policy, so behaviour lives here.
const applyTheme = (theme) => document.documentElement.setAttribute('data-theme', theme);

chrome.storage.local.get(['flowScribeTheme']).then(({ flowScribeTheme }) => {
  if (flowScribeTheme) applyTheme(flowScribeTheme === 'light' ? 'light' : 'dark');
});

document.getElementById('closeBtn').addEventListener('click', () => window.close());
