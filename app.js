// Forge Arcade as an app: registers the service worker and powers the Install buttons.
// Chrome/Edge: Install opens the browser's real install prompt.
// Safari/iPhone/iPad: websites can't install themselves, so Install shows the exact steps.
(() => {
  const VERSION = '2026.12.14-10';
  window.FORGE_VERSION = VERSION;
  if ('serviceWorker' in navigator) {
    addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
        reg.update().catch(() => {});                       // look for a new version every time the app opens
      }).catch(() => {});
    });
    // When a new version takes over, reload once so you're never stuck on an old one
    let reloaded = false;
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloaded) return;
      reloaded = true;
      location.reload();
    });
  }
  const ua = navigator.userAgent;
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const firefox = /Firefox/.test(ua);
  const chromium = /Chrome|Chromium|Edg\//.test(ua);
  const safari = !ios && !firefox && !chromium;   // Safari on a Mac (or another WebKit browser)
  let promptEvent = null;

  const SHARE = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 3v11M8 7l4-4 4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M6 11H5v9h14v-9h-1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const INSTALL_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 7v6M9 10l3 3 3-3M8 21h8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const DOTS = '<b>⋮</b>';
  const chromeSteps = (where) => [
    `Open this page in <b>Chrome</b>${where ? ' ' + where : ''}.`,
    `Click the install icon ${INSTALL_ICON} at the right of the address bar.`,
    `Or open the ${DOTS} menu → <b>Cast, save, and share</b> → <b>Install page as app</b>.`,
    'Click <b>Install</b>.',
  ];
  const edgeSteps = [
    'Open this page in <b>Microsoft Edge</b>.',
    'Click the <b>App available</b> icon in the address bar, or open the <b>⋯</b> menu → <b>Apps</b> → <b>Install this site as an app</b>.',
    'Click <b>Install</b>.',
  ];
  // Every device, and the browsers that can install Forge Arcade on it
  const GUIDES = [
    { id: 'ios', name: 'iPhone & iPad', note: 'Games show touch controls on screen, and you can also connect a game controller.', browsers: [
      { name: 'Safari', steps: [`Tap the Share button ${SHARE} (at the bottom on iPhone, at the top on iPad).`, 'Scroll down and tap <b>Add to Home Screen</b>.', 'Make sure <b>Open as Web App</b> is on (if you see it), then tap <b>Add</b>.'] },
      { name: 'Chrome', steps: [`Tap the Share button ${SHARE} in the address bar.`, 'Tap <b>Add to Home Screen</b>, then <b>Add</b>.'] },
    ] },
    { id: 'mac', name: 'Mac', browsers: [
      { name: 'Safari', steps: [`Click the Share button ${SHARE} at the top right of Safari, or open the <b>File</b> menu at the very top of your screen.`, 'Click <b>Add to Dock…</b>', 'Click <b>Add</b>. Forge Arcade appears in your Dock and Launchpad.'] },
      { name: 'Chrome', steps: chromeSteps() },
      { name: 'Edge', steps: edgeSteps },
    ] },
    { id: 'windows', name: 'Windows', browsers: [
      { name: 'Edge', steps: edgeSteps.concat('Forge Arcade appears in your Start menu. Right-click it to pin it to the taskbar.') },
      { name: 'Chrome', steps: chromeSteps().concat('Forge Arcade appears in your Start menu.') },
    ] },
    { id: 'chromeos', name: 'Chromebook', browsers: [
      { name: 'Chrome', steps: chromeSteps().concat('Forge Arcade appears in your Launcher. Right-click it to pin it to the shelf.') },
    ] },
    { id: 'android', name: 'Android', note: 'Games show touch controls on screen, and you can also connect a game controller.', browsers: [
      { name: 'Chrome', steps: [`Tap the ${DOTS} menu at the top right.`, 'Tap <b>Add to Home screen</b>, then <b>Install</b>.'] },
      { name: 'Samsung Internet', steps: ['Tap the <b>☰</b> menu at the bottom right.', 'Tap <b>Add page to</b> → <b>Home screen</b>, then <b>Add</b>.'] },
      { name: 'Firefox', steps: [`Tap the ${DOTS} menu.`, 'Tap <b>Add app to Home screen</b> (or <b>Install</b>), then <b>Add</b>.'] },
    ] },
    { id: 'linux', name: 'Linux', browsers: [
      { name: 'Chrome or Chromium', steps: chromeSteps().concat('Forge Arcade appears in your apps menu.') },
      { name: 'Edge', steps: edgeSteps },
    ] },
    { id: 'steamdeck', name: 'Steam Deck', browsers: [
      { name: 'Chrome (Desktop Mode)', steps: ['Hold the power button and choose <b>Switch to Desktop</b>.', 'Install <b>Google Chrome</b> from the Discover store if you don\'t have it.', 'Open this page in Chrome and click the install icon in the address bar, then <b>Install</b>.', 'Tip: in Steam, choose <b>Add a Non-Steam Game</b> and pick Forge Arcade to play it from Gaming Mode.'] },
    ] },
  ];
  const FIREFOX_NOTE = 'Firefox on computers can\'t install website apps. Use Safari, Chrome or Edge instead.';
  function detect() {
    if (ios) return 'ios';
    if (/Android/.test(ua)) return 'android';
    if (/CrOS/.test(ua)) return 'chromeos';
    if (/Windows/.test(ua)) return 'windows';
    if (/Macintosh/.test(ua)) return 'mac';
    if (/Linux/.test(ua)) return 'linux';
    return 'windows';
  }
  // Which browser to list first on this device
  function browserFirst(guide) {
    const mine = /SamsungBrowser/.test(ua) ? 'Samsung' : /Edg\//.test(ua) ? 'Edge' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS|Chromium/.test(ua) ? 'Chrom' : 'Safari';
    return guide.browsers.slice().sort((a, b) => (b.name.startsWith(mine) ? 1 : 0) - (a.name.startsWith(mine) ? 1 : 0));
  }

  // The install guide: a menu of devices with the steps for each
  let dlg = null;
  function showSteps(deviceId) {
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'install-dlg';
      dlg.setAttribute('aria-labelledby', 'install-title');
      dlg.innerHTML = `<div class="install-head"><img src="icons/icon-192.png" alt="" width="56" height="56"><div><h2 id="install-title">Install Forge Arcade</h2><p>Choose your device</p></div></div>
        <div class="install-now" hidden><button class="btn" type="button" id="install-now">Install now</button><span>One click in this browser</span></div>
        <div class="os-tabs" role="tablist" aria-label="Devices"></div>
        <div class="os-panel" role="tabpanel" tabindex="0"></div>
        <form method="dialog"><button class="btn ghost" type="submit">Close</button></form>`;
      document.body.append(dlg);
      dlg.querySelector('#install-now').addEventListener('click', () => { dlg.close(); install(); });
      const tabs = dlg.querySelector('.os-tabs');
      tabs.innerHTML = GUIDES.map((g) => `<button type="button" role="tab" data-os="${g.id}">${g.name}</button>`).join('');
      tabs.addEventListener('click', (e) => { const b = e.target.closest('[data-os]'); if (b) pick(b.dataset.os); });
      tabs.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        const list = [...tabs.children], i = list.indexOf(document.activeElement);
        const next = list[(i + (e.key === 'ArrowRight' ? 1 : list.length - 1)) % list.length];
        next.focus(); pick(next.dataset.os); e.preventDefault();
      });
    }
    function pick(id) {
      const g = GUIDES.find((x) => x.id === id) || GUIDES[0];
      dlg.querySelectorAll('[data-os]').forEach((b) => { b.setAttribute('aria-selected', String(b.dataset.os === g.id)); b.tabIndex = b.dataset.os === g.id ? 0 : -1; });
      const firefoxDesktop = /Firefox/.test(ua) && !/Android/.test(ua) && g.id === detect() && g.id !== 'ios' && g.id !== 'android';
      dlg.querySelector('.os-panel').innerHTML =
        (firefoxDesktop ? `<p class="os-note warn">${FIREFOX_NOTE}</p>` : '') +
        browserFirst(g).map((b) => `<h3>${b.name}</h3><ol>${b.steps.map((t) => `<li>${t}</li>`).join('')}</ol>`).join('') +
        (g.note ? `<p class="os-note">${g.note}</p>` : '');
    }
    dlg.querySelector('.install-now').hidden = !promptEvent;
    pick(deviceId || detect());
    dlg.showModal();
    const sel = dlg.querySelector('[aria-selected="true"]');
    if (sel) sel.focus();
  }

  async function install() {
    if (promptEvent) {
      promptEvent.prompt();
      await promptEvent.userChoice.catch(() => {});
      promptEvent = null;
      return;
    }
    showSteps();
  }

  // Install buttons: one in the top menu of every page, one in the homepage section
  const buttons = [];
  function addHeaderButton() {
    const nav = document.querySelector('header nav');
    if (!nav || document.getElementById('install-btn')) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.id = 'install-btn';
    b.className = 'install-btn';
    b.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Install</span>';
    b.addEventListener('click', install);
    const gh = [...nav.querySelectorAll('a')].find((x) => x.textContent === 'GitHub');
    nav.insertBefore(b, gh || null);   // in the menu, just before GitHub
    buttons.push(b);
  }
  const band = document.getElementById('app-band');
  const bandBtn = document.getElementById('app-install');
  // Moderators see the game inbox. (This only changes what the menu shows: approving a game
  // still needs the jacob-games-001 GitHub account.)
  // Forge Studio in the menu on every page
  (function studioLink() {
    const nav = document.querySelector('header nav');
    if (!nav || nav.querySelector('a[href="studio.html"]')) return;
    const a = document.createElement('a'); a.href = 'studio.html'; a.textContent = 'Studio';
    const make = nav.querySelector('a[href="create.html"]');
    if (make && make.nextSibling) nav.insertBefore(a, make.nextSibling); else nav.appendChild(a);
  })();
  function modLink() {
    const nav = document.querySelector('header nav');
    if (!nav) return;
    let link = document.getElementById('nav-inbox');
    if (window.ForgeMods && window.ForgeMods.isMod()) {
      if (!link) {
        link = document.createElement('a');
        link.id = 'nav-inbox'; link.href = 'mod.html'; link.textContent = '📥 Inbox';
        if (/mod\.html$/.test(location.pathname)) link.setAttribute('aria-current', 'page');
        nav.appendChild(link);
      }
    } else if (link) link.remove();
  }
  // ---- Share Forge Arcade: a QR code friends can scan, plus Share and Copy ----
  const SITE = 'https://jacob-games-001.github.io/forge-arcade/';
  function openShare(e) {
    if (e) e.preventDefault();
    let box = document.getElementById('share-box');
    if (!box) {
      box = document.createElement('div');
      box.id = 'share-box';
      box.className = 'share-box';
      box.innerHTML = `<div class="share-card" role="dialog" aria-modal="true" aria-labelledby="share-h">
        <button class="share-x" type="button" aria-label="Close">✕</button>
        <h2 id="share-h">Share Forge Arcade</h2>
        <p>Friends can point their phone camera at this code to play.</p>
        <img src="icons/qr.png" alt="QR code for ${SITE}" width="260" height="260">
        <p class="share-url">${SITE.replace('https://', '')}</p>
        <div class="share-btns"><button class="btn" type="button" id="share-send">📤 Share link</button><button class="btn ghost" type="button" id="share-copy">Copy link</button></div>
      </div>`;
      document.body.appendChild(box);
      const close = () => { box.hidden = true; };
      box.addEventListener('click', (ev) => { if (ev.target === box) close(); });
      box.querySelector('.share-x').addEventListener('click', close);
      addEventListener('keydown', (ev) => { if (ev.key === 'Escape') close(); });
      const send = box.querySelector('#share-send');
      if (!navigator.share) send.hidden = true;
      send.addEventListener('click', () => navigator.share({ title: 'Forge Arcade', text: 'Play free games with me on Forge Arcade!', url: SITE }).catch(() => {}));
      box.querySelector('#share-copy').addEventListener('click', async (ev) => {
        try { await navigator.clipboard.writeText(SITE); ev.target.textContent = 'Copied!'; } catch (err) { ev.target.textContent = SITE; }
        setTimeout(() => { ev.target.textContent = 'Copy link'; }, 1800);
      });
    }
    box.hidden = false;
    box.querySelector('.share-x').focus();
  }
  window.ForgeShare = openShare;
  function setup() {
    document.querySelectorAll('[data-share]').forEach((el) => el.addEventListener('click', openShare));
    const foot2 = document.querySelector('footer .wrap span:last-child');
    if (foot2 && !document.getElementById('share-link')) {
      const s = document.createElement('a');
      s.href = '#'; s.id = 'share-link'; s.textContent = '📷 Share Forge Arcade';
      s.addEventListener('click', openShare);
      foot2.prepend(s, document.createTextNode(' · '));
    }
    if (window.ForgeAccount) { window.ForgeAccount.onChange(modLink); window.ForgeAccount.ready.then(modLink); }
    // Phones: fold the menu away behind a ☰ button
    const head = document.querySelector('header .wrap'), nav = head && head.querySelector('nav');
    if (nav && !document.getElementById('menu-btn')) {
      nav.id = nav.id || 'site-nav';
      const b = document.createElement('button');
      b.id = 'menu-btn'; b.type = 'button'; b.className = 'menu-btn';
      b.setAttribute('aria-label', 'Menu'); b.setAttribute('aria-expanded', 'false'); b.setAttribute('aria-controls', nav.id);
      b.innerHTML = '<span></span><span></span><span></span>';
      b.addEventListener('click', () => {
        const open = !document.body.classList.contains('menu-open');
        document.body.classList.toggle('menu-open', open);
        b.setAttribute('aria-expanded', String(open));
      });
      nav.addEventListener('click', (e) => { if (e.target.closest('a')) { document.body.classList.remove('menu-open'); b.setAttribute('aria-expanded', 'false'); } });
      head.appendChild(b);
    }
    const ver = document.querySelector('footer .wrap span:first-child');
    if (ver && !document.getElementById('app-version')) {
      const v = document.createElement('span');
      v.id = 'app-version';
      v.textContent = ' · Version ' + VERSION;
      ver.append(v);
    }
    const foot = document.querySelector('footer .wrap span:last-child');
    if (foot && !document.getElementById('install-help')) {
      const a = document.createElement('a');
      a.href = '#'; a.id = 'install-help'; a.textContent = 'Install the app';
      a.addEventListener('click', (e) => { e.preventDefault(); showSteps(); });
      foot.append(' · ', a);
    }
    if (standalone) { if (band) band.hidden = true; return; }   // already the app: no Install buttons
    addHeaderButton();
    if (bandBtn) { bandBtn.hidden = false; bandBtn.textContent = 'Install app'; bandBtn.addEventListener('click', install); buttons.push(bandBtn); }
    const how = document.getElementById('app-how');
    if (how) how.textContent = 'Get Forge Arcade in its own window, with its own icon. Click Install.';
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setup); else setup();

  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); promptEvent = e; });
  addEventListener('appinstalled', () => {
    buttons.forEach((b) => { b.hidden = true; });
    const how = document.getElementById('app-how');
    if (how) how.textContent = 'Installed! Open Forge Arcade from your apps.';
  });
  window.ForgeApp = { install, showSteps, GUIDES, detect };   // for testing
})();
