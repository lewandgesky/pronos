// Keeps Chrome's early `beforeinstallprompt` until the install sheet (install-prompt.tsx) hydrates.
window.addEventListener('beforeinstallprompt', function (e) {
  e.preventDefault();
  window.__pwaInstallEvent = e;
  window.dispatchEvent(new Event('pwa-install-available'));
});
