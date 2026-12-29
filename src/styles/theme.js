// Runs in <head> so the first paint already matches the system theme.
document.documentElement.setAttribute(
  'data-theme',
  window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
);
