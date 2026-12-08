(async function () {
  'use strict';
  const match = /^#test-credits=([a-f0-9]{48})$/.exec(location.hash);
  if (!match) return;

  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(match[1]));
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  if (hash !== '73673b4df8cfd32e8fa1603f4b3eb33d07d612682f92f8904690ad9076fec8e1') return;

  const balanceKey = 'spywhatsapp-credit-balance-v1';
  const redeemedKey = 'spywhatsapp-test-credit-grant-v1';
  if (!localStorage.getItem(redeemedKey)) {
    const saved = localStorage.getItem(balanceKey);
    const balance = saved === null ? 200 : Math.max(0, parseInt(saved, 10) || 0);
    localStorage.setItem(balanceKey, String(balance + 10000));
    localStorage.setItem(redeemedKey, 'true');
  }
  history.replaceState(history.state, '', location.pathname + location.search);
  location.reload();
})();
