const form = document.querySelector('#pair');
const phone = document.querySelector('#phone');
const button = form.querySelector('button');
const instructions = document.querySelector('#instructions');
const code = document.querySelector('#code');
const status = document.querySelector('#status');
let timer;
let deadline;

function finish(message) {
  clearTimeout(timer);
  instructions.hidden = true;
  code.textContent = '';
  status.textContent = message;
  button.disabled = false;
}

async function poll(ticket) {
  if (Date.now() >= deadline) {
    finish('Pairing timed out. Check Linked devices in WhatsApp or request a new code.');
    return;
  }
  try {
    const response = await fetch('/pair/api/status', {
      headers: { authorization: `Bearer ${ticket}` },
      signal: AbortSignal.timeout(8000)
    });
    if (response.ok) {
      const result = await response.json();
      if (result.status === 'online') {
        finish('Bot online. Send .ping (the default prefix) in your WhatsApp self-chat to test it.');
        return;
      }
      if (result.status === 'expired') {
        finish('Pairing expired. Request a new code.');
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
  status.textContent = 'Requesting a code…';
  try {
    const response = await fetch('/pair/api/start', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ phoneNumber: phone.value }),
      signal: AbortSignal.timeout(20_000)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error ?? 'Pairing is unavailable. Try again shortly.');
    phone.value = '';
    code.textContent = result.code;
    instructions.hidden = false;
    status.textContent = 'Waiting for WhatsApp to link…';
    deadline = Date.now() + result.expiresIn;
    timer = setTimeout(() => poll(result.ticket), 2000);
  } catch (error) {
    finish(error.name === 'TimeoutError' ? 'The request timed out. Try again shortly.' : error.message);
  }
});
