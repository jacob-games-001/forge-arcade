// Forge Arcade as an app: registers the service worker and powers the "Get the app" section.
(() => {
  if ('serviceWorker' in navigator) {
    addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
  const box = document.getElementById('app-band');
  if (!box) return;
  const btn = document.getElementById('app-install'), how = document.getElementById('app-how');
  const ua = navigator.userAgent;
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (standalone) { box.hidden = true; return; }   // already using the app
  const ios = /iPhone|iPad|iPod/.test(ua) || (ua.includes('Mac') && navigator.maxTouchPoints > 1);
  const safari = /Safari/.test(ua) && !/Chrome|Chromium|Edg|OPR|Firefox/.test(ua);
  if (ios) how.textContent = 'On iPhone or iPad: tap the Share button, then "Add to Home Screen".';
  else if (safari) how.textContent = 'In Safari on a Mac: open the File menu and choose "Add to Dock".';
  else how.textContent = 'In Chrome or Edge: click the install icon at the right of the address bar, or open the browser menu and choose "Install Forge Arcade".';
  let promptEvent = null;
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    promptEvent = e;
    btn.hidden = false;
    how.textContent = 'Install it to get Forge Arcade in its own window, with its own icon.';
  });
  btn.addEventListener('click', async () => {
    if (!promptEvent) return;
    promptEvent.prompt();
    await promptEvent.userChoice.catch(() => {});
    promptEvent = null;
    btn.hidden = true;
  });
  addEventListener('appinstalled', () => { how.textContent = 'Installed! Open Forge Arcade from your apps.'; btn.hidden = true; });
})();
