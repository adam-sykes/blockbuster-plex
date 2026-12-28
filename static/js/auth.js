// The membership gate: Plex sign-in in a popup, or in this tab if popups are blocked.
const POLL_MS = 1500;
const GIVE_UP_MS = 15 * 60 * 1000;
const POPUP_WAIT_MS = 8000;

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let attempt = 0; // a newer sign-in cancels the polling of an older one

async function api(path, method = 'GET') {
  const response = await fetch(`/api/auth/${path}`, { method });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw Object.assign(new Error(body.detail || response.statusText), { status: response.status });
  }
  return body;
}

function showGate(message = '') {
  $('gate').hidden = false;
  $('gate-status').textContent = message;
}

// Resolves with the username once signed in, or null if a newer attempt took over.
async function poll(pinId) {
  const mine = ++attempt;
  const deadline = Date.now() + GIVE_UP_MS;
  while (mine === attempt && Date.now() < deadline) {
    try {
      const body = await api(`poll/${pinId}`);
      if (body.authenticated) return body.username;
    } catch (error) {
      // Another tab may have finished this sign-in and used up the PIN.
      const session = await api('me').catch(() => null);
      if (session) return session.username;
      if (error.status !== 502 && error.status !== undefined) throw error;
    }
    await sleep(POLL_MS);
  }
  if (mine !== attempt) return null;
  throw new Error('Sign-in timed out. Please try again.');
}

async function signIn(done) {
  attempt += 1;
  // Opened before any await, or the browser treats it as unrequested and blocks it.
  const popup = window.open('', 'plex-auth', 'width=600,height=700');
  if (popup) popup.opener = null;
  showGate('Contacting Plex...');
  try {
    const { pin_id: pinId, auth_url: url } = await api(`login?popup=${Boolean(popup)}`, 'POST');
    if (!popup) {
      location.assign(url); // Plex sends this tab back with ?plex_pin=
      return;
    }
    popup.location.replace(url);
    showGate('Finish signing in in the Plex window. Closed it? Press the button again.');
    const username = await poll(pinId);
    if (username === null) return;
    popup.close();
    done(username);
  } catch (error) {
    popup?.close();
    showGate(error.message);
  }
}

// Back from app.plex.tv, either in this tab or in the popup.
async function resume(pinId, inPopup) {
  showGate('Checking your membership...');
  if (inPopup) {
    // The store tab does the polling and closes this window. Step in only if it does not.
    for (let waited = 0; waited < POPUP_WAIT_MS; waited += POLL_MS) {
      await sleep(POLL_MS);
      const session = await api('me').catch(() => null);
      if (session) {
        window.close();
        return session.username; // still open: show the store here
      }
    }
  }
  const username = await poll(pinId);
  if (inPopup) window.close();
  return username;
}

function admit(username) {
  $('gate').hidden = true;
  $('logout').hidden = !username; // no name: sign-in is turned off
}

export async function requireMember() {
  const params = new URLSearchParams(location.search);
  const pinId = Number(params.get('plex_pin'));
  if (pinId) history.replaceState(null, '', location.pathname);

  $('logout').addEventListener('click', async () => {
    await api('logout', 'POST').catch(() => {});
    location.reload();
  });

  let message = '';
  try {
    admit((await api('me')).username);
    if (params.has('popup')) window.close();
    return;
  } catch (error) {
    if (error.status !== 401) message = error.message;
  }

  await new Promise((resolve) => {
    const done = (username) => {
      admit(username);
      resolve();
    };
    $('signin').addEventListener('click', () => signIn(done));
    showGate(message);
    if (pinId) {
      resume(pinId, params.has('popup'))
        .then((username) => username !== null && done(username))
        .catch((error) => showGate(error.message));
    }
  });
}
