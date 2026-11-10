export function page(opts: { title: string; nav: string; body: string; userEmail?: string; authOn?: boolean }): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(opts.title)} · Eunlor</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=Inter:wght@400;500&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="/dashboard/assets/styles.css" />
</head>
<body>
  <a class="skip" href="#main">Skip to content</a>
  <div class="shell">
    <aside class="rail">
      <div class="brand">
        <div class="brand-mark">Eunlor <span>lab</span></div>
        <div class="fig">Voice agent eval</div>
      </div>
      <nav class="nav" aria-label="Primary">
        <a href="/dashboard" class="${cls(opts.nav === 'runs')}">Runs</a>
        <a href="/dashboard/live" class="${cls(opts.nav === 'live')}">Live call</a>
        <a href="/dashboard/scenarios" class="${cls(opts.nav === 'scenarios')}">Scenarios</a>
        <a href="/dashboard/call-my-agent" class="${cls(opts.nav === 'call')}">Call my agent</a>
        ${opts.authOn ? `<a href="/dashboard/settings" class="${cls(opts.nav === 'settings')}">Settings</a>` : ''}
        ${opts.authOn ? `<a href="/api/eunlor/logout">Sign out</a>` : ''}
      </nav>
      <div class="rail-foot">${opts.userEmail ? esc(opts.userEmail) : 'Local · $0 mode'}</div>
    </aside>
    <main class="stage" id="main">${opts.body}</main>
  </div>
</body>
</html>`;
}

export function esc(s: unknown): string {
  return String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function cls(on: boolean): string {
  return on ? 'is-active' : '';
}

export function fmtRate(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return 'n/a';
  return `${Math.round(n * 1000) / 10}%`;
}

export function fmtMs(n: number | undefined): string {
  if (n === undefined || Number.isNaN(n)) return '—';
  return `${Math.round(n)} ms`;
}

export function td(label: string, inner: string): string {
  return `<td data-label="${esc(label)}">${inner}</td>`;
}
