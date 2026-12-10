const form = document.querySelector('#pair');
const phone = document.querySelector('#phone');
const phoneField = document.querySelector('#phone-field');
const method = document.querySelector('#method');
const button = form.querySelector('button');
const instructions = document.querySelector('#instructions');
const code = document.querySelector('#code');
const qrImage = document.querySelector('#qr');
const instructionTitle = document.querySelector('#instruction-title');
const instructionText = document.querySelector('#instruction-text');
const status = document.querySelector('#status');
let timer;
let deadline;
let qrUrl;
let activeMode = 'code';

function clearQR() {
  if (qrUrl) URL.revokeObjectURL(qrUrl);
  qrUrl = undefined;
  qrImage.removeAttribute('src');
}

function finish(message) {
  clearTimeout(timer);
  instructions.hidden = true;
  code.textContent = '';
  clearQR();
  status.textContent = message;
  button.disabled = false;
}

method.addEventListener('change', () => {
  const useCode = method.value === 'code';
  phoneField.hidden = !useCode;
  phone.required = useCode;
});

async function loadQR(ticket) {
  const response = await fetch('/pair/api/qr', {
    headers: { authorization: `Bearer ${ticket}` },
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error('QR code is not available. Try again.');
  const image = await response.blob();
  clearQR();
  qrUrl = URL.createObjectURL(image);
  qrImage.src = qrUrl;
}

async function poll(ticket) {
  if (Date.now() >= deadline) {
    finish('Pairing timed out. Check Linked devices in WhatsApp or start again.');
    return;
  }
  try {
    if (activeMode === 'qr') await loadQR(ticket);
    const response = await fetch('/pair/api/status', {
      headers: { authorization: `Bearer ${ticket}` },
      signal: AbortSignal.timeout(8000)
    });
    if (response.ok) {
      const result = await response.json();
      if (result.status === 'online') {
        finish('WhatsApp connected. Your Vectra-XMD session is online.');
        return;
      }
      if (result.status === 'expired') {
        finish('Pairing expired. Start a new request.');
        return;
      }
    }
  } catch {
    status.textContent = 'Waiting to confirm the connection…';
  }
  timer = setTimeout(() => poll(ticket), 2000);
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (button.disabled) return;
  button.disabled = true;
  clearQR();
  status.textContent = 'Starting secure pairing…';
  try {
    const selectedMethod = method.value;
    activeMode = selectedMethod;
    const body = { mode: selectedMethod };
    if (selectedMethod === 'code') body.phoneNumber = phone.value;
    const response = await fetch('/pair/api/start', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(25_000)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error ?? 'Pairing is unavailable. Try again shortly.');
    if (selectedMethod === 'code') {
      phone.value = '';
      code.textContent = result.code;
      qrImage.hidden = true;
      code.hidden = false;
      instructionTitle.textContent = 'Your pairing code';
      instructionText.innerHTML = 'In WhatsApp, open <strong>Linked devices → Link a device → Link with phone number instead</strong> and enter this code.';
    } else {
      code.hidden = true;
      qrImage.hidden = false;
      instructionTitle.textContent = 'Scan this QR code';
      instructionText.textContent = 'In WhatsApp, open Linked devices → Link a device, then scan this QR code.';
      await loadQR(result.ticket);
    }
    instructions.hidden = false;
    status.textContent = 'Keep this page open while WhatsApp connects…';
    deadline = Date.now() + result.expiresIn;
    timer = setTimeout(() => poll(result.ticket), 2000);
  } catch (error) {
    finish(error.name === 'TimeoutError' ? 'The request timed out. Try again shortly.' : error.message);
  }
});
