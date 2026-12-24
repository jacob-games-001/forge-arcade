(() => {
  'use strict';
  const account = window.ForgeAccount;
  const el = id => document.getElementById('island-' + id);
  if (!account || !el('buy')) return;
  const button = el('buy'), consent = el('consent'), feedback = el('feedback');
  const platform = el('platform');
  if (new URLSearchParams(location.search).get('edition') === 'windows' || /Windows/i.test(navigator.userAgent)) platform.value = 'win';
  platform.addEventListener('change', refresh);
  let buyer = null;
  el('claim').addEventListener('click', async () => {
    el('claim').disabled = true;
    try {
      if (!matches(buyer)) throw Error();
      const result = await account.claimIsland(el('token').value);
      feedback.textContent = result ? 'Added 1,000 ForgeBucks to your Forge profile.' : 'This profile already claimed the bonus.';
    } catch {
      feedback.textContent = 'Check your Windows code and purchasing profile. Use an updated browser.';
    } finally { el('claim').disabled = false; }
  });
  function refresh() {
    buyer = account.mode === 'device' ? account.profile?.id : null;
    const ready = /^d-[a-f0-9]{24}$/.test(buyer || '');
    el('signin').hidden = ready;
    el('order').hidden = !ready;
    el('player').textContent = ready ? account.profile.username : '';
    const win = platform.value === 'win';
    el('mac').hidden = win;
    el('win').hidden = el('bonus').hidden = !win;
    el('token').value = '';
    button.textContent = 'Buy for ' + (win ? 'Windows' : 'Mac') + ' · $9.99 USD';
    consent.checked = false;
    button.disabled = true;
    feedback.textContent = '';
  }
  function matches(id) {
    const data = JSON.parse(localStorage.getItem('forge-accounts-v1') || '{}');
    return id && id === account.profile?.id && id === data.users?.[data.current]?.profile?.id;
  }
  consent.addEventListener('change', () => { button.disabled = !consent.checked; });
  el('details').addEventListener('close', refresh);
  window.addEventListener('pageshow', refresh);
  account.ready.then(refresh);
  account.onChange(refresh);
  button.addEventListener('click', async () => {
    if (button.disabled || !consent.checked) return;
    const id = buyer, edition = platform.value;
    button.disabled = true;
    feedback.textContent = 'Opening Stripe…';
    try {
      if (!matches(id)) throw Error();
      const bytes = new TextEncoder().encode('island-v1:' + id);
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      const ref = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('');
      const url = new URL('https://buy.stripe.com/28EaEWcip2EoeAn4HXe7m01');
      url.searchParams.set('client_reference_id', (edition === 'win' ? 'win_' : '') + ref);
      if (edition !== platform.value || id !== buyer || !matches(id) || !consent.checked) throw Error();
      location.assign(url.href);
    } catch {
      refresh();
      feedback.textContent = 'Couldn’t verify your Forge profile. Reload this page and sign in again.';
    }
  });
})();
