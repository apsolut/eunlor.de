import { esc, logoMark } from '../dashboard/html.js';
import type { SignupMode } from './policy.js';
import type { InviteRow } from './instance.js';

export function signupPageTitle(opts: { firstUser: boolean; mode: SignupMode; invite?: string }): string {
  if (opts.firstUser) return 'Create the admin account';
  if (opts.mode === 'closed') return 'Signup is closed';
  if (opts.mode === 'invite' && !opts.invite) return 'Invite required';
  return 'Create an account';
}

export function authPage(opts: { title: string; kicker?: string; body: string; wide?: boolean }): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(opts.title)} · Eunlor</title>
  <link rel="icon" href="/dashboard/assets/favicon.svg" type="image/svg+xml" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=Inter:wght@400;500&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="/dashboard/assets/styles.css" />
</head>
<body class="auth-body">
  <a class="skip" href="#main">Skip to content</a>
  <div class="auth-shell${opts.wide ? ' wide' : ''}" id="main">
    <header class="auth-brand">
      <a class="wordmark" href="/dashboard">
        ${logoMark()}
        <span class="wordmark-type">
          <span class="brand-mark">Eunlor</span>
          <span class="fig">Voice agent eval</span>
        </span>
      </a>
    </header>
    <p class="kicker">${esc(opts.kicker ?? 'Sign in')}</p>
    <h1>${esc(opts.title)}</h1>
    ${opts.body}
  </div>
</body>
</html>`;
}

export function loginBody(opts: {
  error?: string;
  github?: boolean;
  signupAllowed?: boolean;
  signupHint?: string;
  firstUser?: boolean;
  mode?: 'open' | 'invite' | 'closed';
  next?: string;
}): string {
  const next = esc(opts.next ?? '/dashboard');
  return `
    ${opts.error ? `<p class="auth-error" role="alert">${esc(opts.error)}</p>` : ''}
    <p class="lede">${opts.github ? 'Email and password, a passkey, or GitHub.' : 'Email and password, or a passkey.'} Personal access tokens live under Settings after you sign in.</p>
    <form class="auth-form" id="login-form" method="post" action="/api/eunlor/login">
      <input type="hidden" name="next" value="${next}" />
      <label>Email<input type="email" name="email" autocomplete="username webauthn" required /></label>
      <label>Password<input type="password" name="password" autocomplete="current-password" required /></label>
      <button class="pill" type="submit">Sign in</button>
    </form>
    <div class="auth-alts">
      <button class="pill ghost" type="button" id="passkey-btn">Sign in with a passkey</button>
      ${opts.github ? `<a class="pill ghost" href="/api/auth/sign-in/social?provider=github&callbackURL=${next}">Continue with GitHub</a>` : ''}
    </div>
    ${
      opts.signupAllowed
        ? opts.firstUser
          ? `<p class="auth-foot">No account yet? <a href="/signup">Create the first admin</a>.</p>`
          : opts.mode === 'open'
            ? `<p class="auth-foot">No account yet? <a href="/signup">Create an account</a>.</p>`
            : `<p class="auth-foot">No account yet? <a href="/signup">Use an invite</a>.</p>`
        : `<p class="auth-foot">${esc(opts.signupHint ?? 'Signup is closed on this instance. Ask an admin for an invite.')}</p>`
    }
    <script type="module">
      const form = document.getElementById('login-form');
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const data = new FormData(form);
        const res = await fetch('/api/auth/sign-in/email', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ email: data.get('email'), password: data.get('password'), rememberMe: true }),
        });
        if (res.ok) { location.href = data.get('next') || '/dashboard'; return; }
        const err = await res.json().catch(() => ({}));
        location.href = '/login?error=' + encodeURIComponent(err.message || 'Sign in failed');
      });
      document.getElementById('passkey-btn')?.addEventListener('click', async () => {
        const { createAuthClient } = await import('/dashboard/assets/auth-client.js');
        const client = createAuthClient({ baseURL: location.origin });
        const { error } = await client.signIn.passkey();
        if (error) { location.href = '/login?error=' + encodeURIComponent(error.message || 'Passkey sign-in failed'); return; }
        location.href = '/dashboard';
      });
    </script>`;
}

export function signupBody(opts: {
  error?: string;
  mode: SignupMode;
  firstUser: boolean;
  invite?: string;
  github?: boolean;
}): string {
  if (!opts.firstUser && opts.mode === 'closed') {
    return `<p class="auth-error" role="alert">Signup is closed on this instance.</p>
      <p class="auth-foot"><a href="/login">Back to sign in</a></p>`;
  }
  if (!opts.firstUser && opts.mode === 'invite' && !opts.invite) {
    return `<p class="auth-error" role="alert">An invite is required to create an account.</p>
      <p class="lede">Ask an admin to generate an invite from Settings, then open the invite link.</p>
      <p class="auth-foot"><a href="/login">Back to sign in</a></p>`;
  }
  const heading = opts.firstUser
    ? 'The first account becomes the admin for this instance.'
    : opts.mode === 'invite'
      ? 'You are signing up with an invite.'
      : 'Create an account on this Eunlor instance.';
  return `
    ${opts.error ? `<p class="auth-error" role="alert">${esc(opts.error)}</p>` : ''}
    <p class="lede">${esc(heading)}</p>
    <form class="auth-form" id="signup-form" method="post">
      ${opts.invite ? `<input type="hidden" name="invite" value="${esc(opts.invite)}" />` : ''}
      <label>Name<input type="text" name="name" autocomplete="name" required /></label>
      <label>Email<input type="email" name="email" autocomplete="username" required /></label>
      <label>Password<input type="password" name="password" autocomplete="new-password" minlength="8" required /></label>
      <button class="pill" type="submit">${opts.firstUser ? 'Create admin account' : 'Create account'}</button>
    </form>
    ${opts.github ? `<div class="auth-alts"><a class="pill ghost" href="/api/auth/sign-in/social?provider=github&callbackURL=/dashboard">Continue with GitHub</a></div>` : ''}
    <p class="auth-foot"><a href="/login">Already have an account? Sign in</a></p>
    <script type="module">
      const form = document.getElementById('signup-form');
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const data = new FormData(form);
        const payload = {
          name: data.get('name'),
          email: data.get('email'),
          password: data.get('password'),
          invite: data.get('invite'),
        };
        const res = await fetch('/api/eunlor/signup', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify(payload),
        });
        const body = await res.json().catch(() => ({}));
        if (res.ok) {
          await fetch('/api/auth/sign-in/email', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ email: payload.email, password: payload.password, rememberMe: true }),
          });
          location.href = '/dashboard';
          return;
        }
        location.href = '/signup?invite=' + encodeURIComponent(data.get('invite') || '') + '&error=' + encodeURIComponent(body.error || 'Sign up failed');
      });
    </script>`;
}

export function settingsBody(opts: {
  email: string;
  role: string;
  mode: SignupMode;
  admin: boolean;
  keys: { id: string; name: string; start?: string; createdAt?: string; lastUsedAt?: string }[];
  invites: InviteRow[];
  newToken?: string;
  newInvite?: string;
  error?: string;
  github?: boolean;
  signupPinned?: boolean;
}): string {
  const keyRows = opts.keys
    .map(
      (k) =>
        `<tr><td data-label="Name">${esc(k.name || 'unnamed')}</td><td data-label="Prefix" class="mono">${esc(k.start ?? k.id.slice(0, 8))}</td><td data-label="Created">${esc(k.createdAt ?? '—')}</td>
         <td data-label="Last used">${esc(k.lastUsedAt ?? 'Never')}</td>
         <td data-label="Actions"><form method="post" action="/api/eunlor/tokens/revoke"><input type="hidden" name="id" value="${esc(k.id)}" />
         <button class="pill ghost" type="submit">Revoke</button></form></td></tr>`,
    )
    .join('');
  const inviteRows = opts.invites
    .map(
      (i) =>
        `<tr><td data-label="Email">${esc(i.email ?? 'any')}</td><td data-label="Expires">${esc(i.expiresAt)}</td><td data-label="Status">${esc(i.usedAt ?? 'open')}</td></tr>`,
    )
    .join('');
  return `
    <p class="kicker">Account</p>
    <h1>Settings</h1>
    <p class="lede">Signed in as ${esc(opts.email)} · ${esc(opts.role)}</p>
    ${opts.error ? `<p class="auth-error" role="alert">${esc(opts.error)}</p>` : ''}
    ${opts.newToken ? `<div class="panel auth-secret"><p class="kicker">New token</p><p>Copy this now. You will not see it again.</p><div class="secret-row"><p class="mono secret" id="new-token">${esc(opts.newToken)}</p><button class="pill ghost" type="button" id="copy-token">Copy</button></div></div>` : ''}
    ${opts.newInvite ? `<div class="panel auth-secret"><p class="kicker">Invite link</p><p class="mono secret">${esc(opts.newInvite)}</p></div>` : ''}

    <section class="panel" style="margin-bottom:24px">
      <div class="panel-hd"><h2>Passkeys</h2></div>
      <div class="panel-bd"><p class="lede">Register a passkey for this browser or security key.</p>
        <button class="pill" type="button" id="add-passkey">Add a passkey</button>
      </div>
    </section>

    <section class="panel" style="margin-bottom:24px">
      <div class="panel-hd"><h2>Personal access tokens</h2></div>
      <div class="panel-bd">
        <p class="lede">Use a token as <span class="mono">Authorization: Bearer</span> for CI, or <span class="mono">eunlor run --upload</span>.</p>
        <form class="auth-form inline" method="post" action="/api/eunlor/tokens">
          <label>Name<input type="text" name="name" placeholder="ci-github" required /></label>
          <button class="pill" type="submit">Create token</button>
        </form>
        <table class="grid compact"><thead><tr><th>Name</th><th>Prefix</th><th>Created</th><th>Last used</th><th></th></tr></thead>
        <tbody>${keyRows || '<tr class="empty-row"><td class="empty-cell" data-label="" colspan="5">No tokens yet.</td></tr>'}</tbody></table>
      </div>
    </section>

    ${
      opts.admin
        ? `<section class="panel">
      <div class="panel-hd"><h2>Signup mode</h2></div>
      <div class="panel-bd">
        <p class="lede">${opts.signupPinned ? 'SIGNUP_MODE is set in the environment and overrides the value saved here. Unset the variable to let this form persist.' : 'After the first admin, choose whether this instance stays invite-only, closes, or opens public signup.'}</p>
        <form class="auth-form inline" method="post" action="/api/eunlor/signup-mode">
          <label>Mode
            <select name="mode">
              <option value="invite"${opts.mode === 'invite' ? ' selected' : ''}>Invite only</option>
              <option value="closed"${opts.mode === 'closed' ? ' selected' : ''}>Closed</option>
              <option value="open"${opts.mode === 'open' ? ' selected' : ''}>Open</option>
            </select>
          </label>
          <button class="pill" type="submit">Save</button>
        </form>
        <form class="auth-form inline" method="post" action="/api/eunlor/invites">
          <label>Invite email (optional)<input type="email" name="email" placeholder="teammate@example.com" /></label>
          <button class="pill ghost" type="submit">Create invite</button>
        </form>
        <table class="grid compact"><thead><tr><th>Email</th><th>Expires</th><th>Status</th></tr></thead>
        <tbody>${inviteRows || '<tr class="empty-row"><td class="empty-cell" data-label="" colspan="3">No invites yet.</td></tr>'}</tbody></table>
      </div>
    </section>`
        : ''
    }
    <script type="module">
      document.getElementById('copy-token')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        const text = document.getElementById('new-token')?.textContent ?? '';
        try { await navigator.clipboard.writeText(text); } catch { /* ignore */ }
        const prev = btn.textContent;
        btn.textContent = 'Copied';
        setTimeout(() => { btn.textContent = prev || 'Copy'; }, 1600);
      });
      document.getElementById('add-passkey')?.addEventListener('click', async () => {
        const { createAuthClient } = await import('/dashboard/assets/auth-client.js');
        const client = createAuthClient({ baseURL: location.origin });
        const { error } = await client.passkey.addPasskey({ name: 'Eunlor' });
        alert(error ? (error.message || 'Could not add passkey') : 'Passkey registered.');
      });
    </script>`;
}
