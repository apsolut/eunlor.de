export function logoMark(): string {
  return `<svg class="logo-mark" viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">
    <rect x="5.5" y="12" width="3.2" height="10" rx="1.1" fill="currentColor"/>
    <rect x="10.6" y="7" width="3.2" height="15" rx="1.1" fill="currentColor"/>
    <rect x="15.7" y="4" width="3.2" height="18" rx="1.1" fill="currentColor"/>
    <rect x="20.8" y="8.5" width="3.2" height="13.5" rx="1.1" fill="currentColor"/>
    <rect x="25.9" y="13" width="3.2" height="9" rx="1.1" fill="currentColor"/>
    <path d="M4 24h24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
  </svg>`;
}

export function page(opts: { title: string; nav: string; body: string; userEmail?: string; authOn?: boolean; banner?: string; mode?: 'mock' | 'live' }): string {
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
<body>
  <a class="skip" href="#main">Skip to content</a>
  <div class="shell">
    <aside class="rail">
      <a class="wordmark" href="/dashboard">
        ${logoMark()}
        <span class="wordmark-type">
          <span class="brand-mark">Eunlor</span>
          <span class="fig">Voice agent eval</span>
        </span>
      </a>
      <nav class="nav" aria-label="Primary">
        <a href="/dashboard" class="${cls(opts.nav === 'overview')}">Overview</a>
        <a href="/dashboard/runs" class="${cls(opts.nav === 'runs')}">Runs</a>
        <a href="/dashboard/live" class="${cls(opts.nav === 'live')}">Live call</a>
        <a href="/dashboard/scenarios" class="${cls(opts.nav === 'scenarios')}">Scenarios</a>
        <a href="/dashboard/call-my-agent" class="${cls(opts.nav === 'call')}">Call my agent</a>
        <a href="/dashboard/run-suite" class="${cls(opts.nav === 'suite')}">Run suite</a>
        <a href="/dashboard/leaderboard" class="${cls(opts.nav === 'leaderboard')}">Leaderboard</a>
        <a href="/dashboard/setup" class="${cls(opts.nav === 'setup')}">Setup</a>
        ${opts.authOn ? `<a href="/dashboard/settings" class="${cls(opts.nav === 'settings')}">Settings</a>` : ''}
        ${opts.authOn ? `<a href="/api/eunlor/logout">Sign out</a>` : ''}
      </nav>
      <div class="rail-foot">${opts.userEmail ? esc(opts.userEmail) : opts.mode === 'mock' ? 'Local · mock mode' : opts.mode === 'live' ? 'Local · live mode' : 'Local · $0 mode'}</div>
    </aside>
    <main class="stage" id="main">${opts.banner ? `<p class="mode-banner" role="status"><strong>${esc(opts.banner)}</strong></p>` : ''}${opts.body}</main>
  </div>
</body>
</html>`;
}

export function esc(s: unknown): string {
  return String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function cls(on: boolean): string {
  return on ? 'is-active' : '';
}

export function fmtRate(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return `${Math.round(n * 1000) / 10}%`;
}

export function fmtMs(n: number | undefined): string {
  if (n === undefined || Number.isNaN(n)) return '—';
  return `${Math.round(n)} ms`;
}

export function td(label: string, inner: string): string {
  return `<td data-label="${esc(label)}">${inner}</td>`;
}
