let token = null;
let selected = null;
let qrUrl = null;
let pairingTimer;
let linking = false;
const $ = id => document.getElementById(id);
function notice(message) { $('notice').textContent = message; }
function clearQR() { if (qrUrl) URL.revokeObjectURL(qrUrl); qrUrl = null; $('qrImage').removeAttribute('src'); $('qrArea').hidden = true; }
function clearCode() {
  clearTimeout(pairingTimer);
  $('pairResult').textContent = '';
}
function selectSession(item) {
  selected = item.sessionId;
  clearQR();
  clearCode();
  $('phone').value = '';
  $('detailTitle').textContent = item.sessionId;
  $('detailStatus').textContent = `Status: ${item.status}`;
  $('details').hidden = false;
}
function reset() { token = null; selected = null; clearQR(); clearCode(); $('phone').value = ''; $('workspace').hidden = true; $('login').hidden = false; $('password').value = ''; }
async function request(path, options = {}) {
  const response = await fetch(path, { ...options, headers: { ...(options.body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, cache: 'no-store' });
  if (response.status === 401 && token) { reset(); throw new Error('Session expired. Sign in again.'); }
  if (!response.ok) { const data = await response.json().catch(() => ({})); throw new Error(data.error || `Request failed (${response.status})`); }
  return response;
}
async function json(path, options) { return (await request(path, options)).json(); }
async function refresh() {
  const { sessions } = await json('/sessions');
  const container = $('sessions'); container.replaceChildren();
  if (!sessions.length) { const p = document.createElement('p'); p.textContent = 'No sessions assigned. Ask your administrator to provision one.'; container.append(p); }
  for (const item of sessions) {
    const b = document.createElement('button'); b.className = 'session';
    const title = document.createElement('strong'); title.textContent = item.sessionId;
    const status = document.createElement('span'); status.textContent = item.status;
    b.append(title, status);
    b.addEventListener('click', () => { if (selected !== item.sessionId) selectSession(item); });
    container.append(b);
  }
  const current = sessions.find(item => item.sessionId === selected);
  if (current) {
    $('detailStatus').textContent = `Status: ${current.status}`;
    if (current.status === 'connected') {
      clearQR();
      clearCode();
    }
  } else if (sessions.length === 1) {
    selectSession(sessions[0]);
  } else {
    selected = null;
    $('details').hidden = true;
    clearQR();
    clearCode();
  }
}
async function action(name, payload) { if (!selected) return; await json(`/sessions/${encodeURIComponent(selected)}/${name}`, { method: 'POST', ...(payload ? { body: JSON.stringify(payload) } : {}) }); await refresh(); }
$('loginForm').addEventListener('submit', async e => { e.preventDefault(); try { const data = await json('/auth/login', { method: 'POST', body: JSON.stringify({ userId: $('userId').value, password: $('password').value }) }); token = data.token; $('password').value = ''; $('login').hidden = true; $('workspace').hidden = false; await refresh(); notice('Signed in. Your token is held in memory only.'); } catch (err) { notice(err.message); } });
$('refresh').addEventListener('click', () => refresh().catch(err => notice(err.message)));
$('logout').addEventListener('click', async () => { try { await json('/auth/logout', { method: 'POST' }); } catch {} reset(); notice('Logged out.'); });
$('connect').addEventListener('click', () => action('connect').then(() => notice('Connection initiated. Refresh for updates.')).catch(err => notice(err.message)));
$('disconnect').addEventListener('click', () => action('disconnect').then(() => { clearQR(); clearCode(); notice('Disconnected.'); }).catch(err => notice(err.message)));
$('showQr').addEventListener('click', async () => { try { clearQR(); const response = await request(`/sessions/${encodeURIComponent(selected)}/qr-image`); qrUrl = URL.createObjectURL(await response.blob()); $('qrImage').src = qrUrl; $('qrArea').hidden = false; notice('Keep this QR code private.'); } catch (err) { notice(err.message); } });
$('pairForm').addEventListener('submit', async event => {
  event.preventDefault();
  if (!selected || linking) return;

  const phoneNumber = $('phone').value.replace(/[\s()+-]/g, '');
  if (!/^[1-9]\d{7,14}$/.test(phoneNumber)) {
    notice('Enter your number with its country code, for example 254712345678.');
    return;
  }

  const path = `/sessions/${encodeURIComponent(selected)}`;
  const sessionId = selected;
  const loginToken = token;
  const isCurrent = () => loginToken === token && sessionId === selected;
  linking = true;
  for (const id of ['linkWhatsApp', 'connect', 'disconnect', 'showQr']) $(id).disabled = true;
  clearCode();
  clearQR();
  notice('Requesting a WhatsApp pairing code…');

  try {
    let { status } = await json(`${path}/status`);
    if (!isCurrent()) return;
    if (['disconnected', 'logged_out', 'error'].includes(status)) {
      ({ status } = await json(`${path}/connect`, { method: 'POST' }));
    }
    if (!isCurrent()) return;
    if (status === 'connected') {
      notice('WhatsApp is already connected.');
      await refresh();
      return;
    }
    if (status !== 'connecting') {
      notice('The session is still reconnecting. Wait a moment and try again.');
      return;
    }

    const result = await json(`${path}/pair`, {
      method: 'POST',
      body: JSON.stringify({ phoneNumber })
    });
    if (!isCurrent()) return;
    if (typeof result.code !== 'string' || !result.code.trim()) {
      throw new Error('Pairing code unavailable. Try again.');
    }

    // Use the server's clock for expiry so device clock skew cannot reveal a stale code.
    const lifetime = Math.min(120_000, result.expiresAt - result.requestedAt);
    if (!Number.isFinite(lifetime) || lifetime <= 0) {
      throw new Error('The pairing code expired. Request a new one.');
    }
    $('phone').value = '';
    $('pairResult').textContent = `Pairing code: ${result.code}`;
    pairingTimer = setTimeout(clearCode, lifetime);
    notice('In WhatsApp, open Linked devices and choose Link with phone number instead.');
    await refresh();
  } catch (error) {
    if (isCurrent()) notice(error.message);
  } finally {
    linking = false;
    for (const id of ['linkWhatsApp', 'connect', 'disconnect', 'showQr']) $(id).disabled = false;
  }
});
window.addEventListener('pagehide', () => {
  clearQR();
  clearCode();
});

// Poll only session status; never poll sensitive QR or pairing-code endpoints.
setInterval(() => { if (token && !document.hidden) refresh().catch(() => {}); }, 15_000);
