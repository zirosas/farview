'use strict';

const form = document.getElementById('delete-form');
const button = document.getElementById('submit');
const message = document.getElementById('message');
const config = window.FARVIEW_CONFIG;

function show(text, kind = '') {
  message.textContent = text;
  message.className = `notice ${kind}`.trim();
}

function httpsUrl(value) {
  try { return new URL(value).protocol === 'https:'; } catch { return false; }
}

const ready = config && httpsUrl(config.supabaseUrl) &&
  httpsUrl(config.signalingUrl) && config.supabaseAnonKey;
button.disabled = !ready;
if (!ready) {
  show('Online deletion is temporarily unavailable. Request deletion by emailing zirosas@gmail.com from your account address.', 'error');
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (!ready || button.disabled || !form.reportValidity()) return;
  const email = document.getElementById('email').value.trim();
  const password = document.getElementById('password').value;
  if (!document.getElementById('confirm').checked) return;

  button.disabled = true;
  let token;
  show('Verifying your account…');
  const authUrl = config.supabaseUrl.replace(/\/+$/, '') + '/auth/v1';
  try {
    const authResponse = await fetch(`${authUrl}/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: config.supabaseAnonKey, 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
      signal: AbortSignal.timeout(20000),
    });
    const auth = await authResponse.json();
    if (!authResponse.ok || !auth.access_token) {
      throw new Error('Could not sign in. Check your email and password, or contact support if you use Google sign-in.');
    }
    token = auth.access_token;
    document.getElementById('password').value = '';
    show('Deleting your account…');
    const response = await fetch(`${config.signalingUrl.replace(/\/+$/, '')}/account`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw new Error('We could not confirm deletion. Please try again or contact zirosas@gmail.com.');
    form.hidden = true;
    show('Your FarView account and associated device data have been deleted.', 'ok');
  } catch (error) {
    show(error.name === 'TimeoutError' || error.name === 'AbortError'
      ? 'The request timed out. If you are unsure whether deletion completed, contact zirosas@gmail.com.'
      : error instanceof TypeError
        ? 'Could not reach the service. Check your connection or email zirosas@gmail.com to request deletion.'
        : error.message || 'Deletion failed. Please contact support.', 'error');
    button.disabled = false;
  } finally {
    // No tokens or credentials are persisted in cookies, localStorage or URLs.
    document.getElementById('password').value = '';
    if (token) {
      fetch(`${authUrl}/logout?scope=local`, {
        method: 'POST',
        headers: { apikey: config.supabaseAnonKey, authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(5000),
      }).catch(() => {});
    }
  }
});
