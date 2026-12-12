// Forge Arcade loading screen: the flame logo, the name, a loading bar along the bottom,
// and the Forge Arcade intro sound (an original "forge strike", made from code).
(() => {
  'use strict';
  const LOGO = '<svg viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="ifl1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffb347"/><stop offset="1" stop-color="#ff5a1f"/></linearGradient><linearGradient id="ifl2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3a0"/><stop offset="1" stop-color="#ffd23a"/></linearGradient></defs>' +
    '<path d="M16 2c2 6 9 8 9 17a9 9 0 0 1-18 0c0-5 3-7 4-11 1 3 2 4 3 5 1-4 0-8 2-11z" fill="url(#ifl1)"/><path d="M16 14c1 3 5 5 5 9a5 5 0 0 1-10 0c0-3 2-4 3-7 1 2 1 2 2 3 0-2-1-3 0-5z" fill="url(#ifl2)"/></svg>';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const css = document.createElement('style');
  css.textContent = `
    #forge-intro { position: fixed; inset: 0; z-index: 1000; display: grid; place-items: center; background: radial-gradient(800px 500px at 50% 42%, #2a1f5c, #0b0918 70%);
                   color: #fff; font-family: Rubik, system-ui, sans-serif; transition: opacity .45s ease; }
    #forge-intro.out { opacity: 0; pointer-events: none; }
    #forge-intro .mark { display: grid; justify-items: center; gap: 18px; }
    #forge-intro .flame { width: 132px; height: 132px; filter: drop-shadow(0 0 0 #ff7a2f00); }
    #forge-intro .flame svg { width: 100%; height: 100%; display: block; }
    #forge-intro .name { font-weight: 800; font-size: clamp(28px, 6vw, 46px); letter-spacing: .32em; padding-left: .32em; opacity: 0; }
    #forge-intro .bar { position: absolute; left: 0; right: 0; bottom: 0; height: 6px; background: #ffffff14; }
    #forge-intro .bar i { display: block; height: 100%; width: 0; background: linear-gradient(90deg, #ff5a1f, #ffd23a); box-shadow: 0 0 12px #ff7a2f; }
    #forge-intro .label { position: absolute; bottom: 18px; left: 0; right: 0; text-align: center; color: #b3acd6; font-size: 14px; letter-spacing: .06em; }
    #forge-intro.go .flame { animation: fi-strike .9s cubic-bezier(.2,.9,.3,1.3) .45s both, fi-glow 1.6s ease-out 1.0s both; }
    #forge-intro.go .name { animation: fi-name .8s ease-out 1.0s both; }
    @keyframes fi-strike { 0% { transform: scale(.2) translateY(30px); opacity: 0; } 60% { transform: scale(1.12); opacity: 1; } 100% { transform: scale(1); opacity: 1; } }
    @keyframes fi-glow { 0% { filter: drop-shadow(0 0 40px #ff7a2f); } 100% { filter: drop-shadow(0 0 6px #ff7a2f88); } }
    @keyframes fi-name { from { opacity: 0; letter-spacing: .7em; } to { opacity: 1; letter-spacing: .32em; } }
    @media (prefers-reduced-motion: reduce) { #forge-intro.go .flame, #forge-intro.go .name { animation: none; opacity: 1; } }`;
  document.head.appendChild(css);

  // ---- The intro sound: whoosh, deep "bwoom", anvil "clang", soft shimmer ----
  let ctx = null;
  function audio() {
    if (!ctx) { const AC = window.AudioContext || window.webkitAudioContext; if (AC) ctx = new AC(); }
    return ctx;
  }
  // target: optional AudioContext (e.g. an OfflineAudioContext to save the sound to a file)
  function playSound(target) {
    const ac = target || audio();
    if (!ac) return false;
    if (!target && ac.state === 'suspended') ac.resume().catch(() => {});
    const t0 = ac.currentTime + 0.05;
    const master = ac.createGain();
    master.gain.value = 0.55;
    // gentle echo
    const delay = ac.createDelay(); delay.delayTime.value = 0.18;
    const fb = ac.createGain(); fb.gain.value = 0.28;
    delay.connect(fb).connect(delay);
    master.connect(ac.destination); master.connect(delay); delay.connect(ac.destination);
    const env = (node, start, peak, attack, decay) => {
      node.gain.setValueAtTime(0.0001, start);
      node.gain.exponentialRampToValueAtTime(peak, start + attack);
      node.gain.exponentialRampToValueAtTime(0.0001, start + attack + decay);
    };
    // 1. whoosh: noise swept up through a filter
    const len = Math.floor(ac.sampleRate * 0.7);
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const noise = ac.createBufferSource(); noise.buffer = buf;
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.2;
    bp.frequency.setValueAtTime(250, t0); bp.frequency.exponentialRampToValueAtTime(3200, t0 + 0.55);
    const nG = ac.createGain(); env(nG, t0, 0.22, 0.45, 0.2);
    noise.connect(bp).connect(nG).connect(master); noise.start(t0); noise.stop(t0 + 0.7);
    // 2. the strike, as the logo lands
    const hit = t0 + 0.55;
    [[55, 0.55, 'sine', 2.4], [82.4, 0.25, 'sine', 2.0], [110, 0.22, 'triangle', 1.6]].forEach(([f, v, type, d]) => {
      const o = ac.createOscillator(); o.type = type;
      o.frequency.setValueAtTime(f * 1.5, hit); o.frequency.exponentialRampToValueAtTime(f, hit + 0.12);
      const g = ac.createGain(); env(g, hit, v, 0.01, d);
      o.connect(g).connect(master); o.start(hit); o.stop(hit + d + 0.1);
    });
    // 3. anvil clang: bright, slightly out-of-tune metal partials
    [[740, 0.09, 1.1], [1123, 0.07, 0.9], [1688, 0.05, 0.7], [2511, 0.035, 0.5], [3390, 0.02, 0.35]].forEach(([f, v, d]) => {
      const o = ac.createOscillator(); o.type = 'sine'; o.frequency.value = f;
      const g = ac.createGain(); env(g, hit, v, 0.004, d);
      o.connect(g).connect(master); o.start(hit); o.stop(hit + d + 0.1);
    });
    // 4. shimmer: a soft rising chord as the name appears
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      const s = hit + 0.35 + i * 0.07;
      const o = ac.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
      const g = ac.createGain(); env(g, s, 0.03, 0.05, 1.0);
      o.connect(g).connect(master); o.start(s); o.stop(s + 1.2);
    });
    return true;
  }

  // ---- The screen ----
  function show({ label = 'Loading…', minTime = 2400, sound = true, until = null } = {}) {
    document.getElementById('forge-intro')?.remove();
    const el = document.createElement('div');
    el.id = 'forge-intro';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-label', 'Loading Forge Arcade');
    el.innerHTML = `<div class="mark"><div class="flame">${LOGO}</div><div class="name">FORGE ARCADE</div></div><div class="label"></div><div class="bar"><i></i></div>`;
    el.querySelector('.label').textContent = label;
    document.body.appendChild(el);
    requestAnimationFrame(() => el.classList.add('go'));
    if (sound) playSound();
    const bar = el.querySelector('.bar i');
    const start = performance.now();
    let ready = !until, finished = false;
    if (until) Promise.resolve(until).then(() => { ready = true; }, () => { ready = true; });
    return new Promise((resolve) => {
      const tick = () => {
        const t = performance.now() - start;
        // The bar fills over minTime, but waits at 90% until the page is ready
        let p = Math.min(1, t / (reduced ? 600 : minTime));
        if (!ready) p = Math.min(p, 0.9);
        bar.style.width = (p * 100).toFixed(1) + '%';
        if (p >= 1 && ready && !finished) {
          finished = true;
          el.classList.add('out');
          setTimeout(() => { el.remove(); resolve(); }, 450);
          return;
        }
        if (!finished) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }

  window.ForgeIntro = { show, playSound };
})();
