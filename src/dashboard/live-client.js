/* Live call console. Renders LiveHub snapshots from /api/live/state and SSE /transcripts. */
(() => {
  const root = document.getElementById('live-root');
  if (!root) return;

  const fmtMs = (n) => (n === undefined || n === null || Number.isNaN(n) ? '—' : `${Math.round(n)} ms`);
  const fmtMoney = (n) => `$${(n ?? 0).toFixed(2)}`;
  const fmtClock = (ms) => {
    const s = Math.max(0, Math.floor(ms / 1000));
    const m = Math.floor(s / 60);
    return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  };

  let state = {
    status: 'idle',
    bargeIns: 0,
    silences: 0,
    estimatedCostUsd: 0,
    callerLevel: 0,
    botLevel: 0,
    lines: [],
  };
  let timerHandle;

  const statusLabel = (s) =>
    ({ idle: 'Idle', live: 'Live', ended: 'Ended', disconnected: 'Disconnected' }[s] || s);

  const meterShape = [0.18, 0.3, 0.45, 0.62, 0.84, 1, 0.9, 0.68, 0.42, 0.55, 0.78, 0.96, 0.72, 0.48, 0.33, 0.52, 0.8, 0.64, 0.4, 0.28, 0.5, 0.74, 0.58, 0.36];
  function meter(level, side) {
    const live = Math.max(0, Math.min(1, level || 0));
    if (live < 0.06) {
      return `<div class="meter" data-side="${side}"><span>${side}</span><div class="meter-bars is-quiet" role="img" aria-label="${side} silent"><i class="baseline"></i></div></div>`;
    }
    const bars = meterShape.map((shape) => {
      const h = Math.max(6, Math.round(6 + shape * 30 * live));
      return `<i class="on" style="height:${h}px"></i>`;
    }).join('');
    return `<div class="meter" data-side="${side}"><span>${side}</span><div class="meter-bars" role="img" aria-label="${side} level">${bars}</div></div>`;
  }

  function goalsPanel() {
    const goals = state.goals || [];
    if (state.status === 'idle') return '';
    const done = goals.filter((g) => g.status === 'done').length;
    const items = goals.map((g) => {
      const cls = g.status === 'done' ? 'is-done' : g.status === 'fail' ? 'is-fail' : '';
      return `<li class="${cls}"><span class="box" aria-hidden="true"></span><span class="g-text">${escapeHtml(g.text)}</span></li>`;
    }).join('');
    return `<section class="panel live-goals-panel">
      <div class="panel-hd"><h2>Scenario goals</h2><span class="kicker">${done}/${goals.length || 0}</span></div>
      <ol class="live-goals">${items || '<li class="g-text" style="padding:16px 24px">No goals on this scenario.</li>'}</ol>
    </section>`;
  }

  function bubble(line) {
    const who = line.speaker === 'bot' ? 'bot' : line.speaker === 'caller' ? 'caller' : 'unknown';
    const t = `${Math.max(0, line.t_ms)} ms`;
    const partial = line.isFinal === false ? ' partial' : '';
    return `<li class="bubble ${who}${partial}">
      <span class="bubble-meta"><span class="who">${who}</span><span class="t">${t}</span></span>
      <p>${escapeHtml(line.text || '…')}</p>
    </li>`;
  }

  function escapeHtml(s) {
    return String(s)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');
  }

  function judgePanel() {
    if (state.status === 'idle') return '';
    if (!state.judge) {
      return `<section class="panel live-judge">
        <div class="panel-hd"><h2>Judge preview</h2><span class="kicker">Pending</span></div>
        <div class="panel-bd"><p class="lede" style="margin:0">The judge fills in after the call ends.</p></div>
      </section>`;
    }
    const j = state.judge;
    const pass = j.overallPass;
    return `<section class="panel live-judge">
      <div class="panel-hd"><h2>Judge preview</h2><span class="badge ${pass ? 'pass' : 'fail'}">${pass ? 'pass' : 'reviewed'}</span></div>
      <div class="panel-bd">
        <ul class="criteria">
          <li class="crit"><div class="crit-hd"><span class="crit-name">Task success</span></div><p class="crit-reason">${escapeHtml(j.taskSuccess || '—')}</p></li>
          <li class="crit"><div class="crit-hd"><span class="crit-name">Hallucination</span></div><p class="crit-reason">${escapeHtml(j.hallucination || '—')}</p></li>
          <li class="crit"><div class="crit-hd"><span class="crit-name">Policy break</span></div><p class="crit-reason">${escapeHtml(j.policyBreak || '—')}</p></li>
        </ul>
        ${j.reason ? `<p class="crit-reason">${escapeHtml(j.reason)}</p>` : ''}
      </div>
    </section>`;
  }

  function noticeHtml() {
    const n = state.notice;
    if (!n || !n.text) return '';
    return `<p class="${n.kind === 'error' ? 'auth-error' : 'lede'} live-notice" role="${n.kind === 'error' ? 'alert' : 'status'}">${escapeHtml(n.text)}</p>`;
  }

  function idleView() {
    const idleKpi = (label, hint) => `<article class="kpi"><p class="label">${label}</p><p class="value">—</p><p class="hint">${hint}</p></article>`;
    return `
      <p class="kicker">Live console</p>
      <h1>Live call</h1>
      <p class="lede">Watch a call as it happens: turns, latency, and a judge preview when it ends.</p>
      ${noticeHtml()}
      <div class="kpi-row live-kpis is-idle">
        ${idleKpi('Agent TTFW', 'Last turn')}
        ${idleKpi('p50 TTFW', 'This call so far')}
        ${idleKpi('Barge-ins', 'Caller spoke over the bot')}
        ${idleKpi('Silences', 'Gaps over 1.5 s')}
        ${idleKpi('Est. cost', '$0 local')}
      </div>
      <div class="live-grid">
        <section class="panel live-chat-panel">
          <div class="panel-hd"><h2>Transcript</h2><span class="kicker">Waiting</span></div>
          <div class="empty live-empty">
            <p>No call is running on this server.</p>
            <p>Place one from the lab, or run <code>eunlor call --local</code> from a terminal.</p>
            <p><a class="pill" href="/dashboard/call-my-agent">Call my agent</a></p>
          </div>
        </section>
        <aside class="live-side">
          <section class="panel">
            <div class="panel-hd"><h2>Judge preview</h2><span class="kicker">Idle</span></div>
            <p class="lede">Scores appear here after the call ends.</p>
          </section>
          <section class="panel">
            <div class="panel-hd"><h2>Scenario goals</h2><span class="kicker">0/0</span></div>
            <p class="lede">Criteria tick off live once a call is placed.</p>
          </section>
        </aside>
      </div>`;
  }

  function activeView() {
    const st = state.status;
    const report = state.reportHref
      ? `<a class="pill ghost" href="${escapeHtml(state.reportHref)}">Open call report</a>`
      : '';
    const stop =
      st === 'live'
        ? `<button class="pill danger" type="button" id="live-stop">Stop</button>`
        : '';
    return `
      <div class="live-head">
        <div>
          <p class="kicker" id="live-status"><span class="pulse ${st === 'live' ? '' : 'is-off'}" aria-hidden="true"></span>${statusLabel(st)}</p>
          <h1>${escapeHtml(state.scenario || 'Live call')}</h1>
          <p class="lede live-meta">
            <span><span class="meta-k">Persona</span>${escapeHtml(state.persona || '—')}</span>
            <span class="sep" aria-hidden="true">·</span>
            <span><span class="meta-k">Target</span>${escapeHtml(state.target || '—')}</span>
          </p>
        </div>
        <div class="live-actions">
          <div class="live-clock-block">
            <p class="live-clock-label">Elapsed</p>
            <div class="live-actions-row">
              <p class="live-clock mono" id="live-timer">00:00</p>
              ${stop}
              ${report}
            </div>
          </div>
        </div>
      </div>
      ${noticeHtml()}
      <div class="kpi-row live-kpis">
        <article class="kpi"><p class="label">Agent TTFW</p><p class="value" id="m-ttfw">${fmtMs(state.lastTtfwMs)}</p><p class="hint">Last turn</p></article>
        <article class="kpi"><p class="label">p50 TTFW</p><p class="value" id="m-p50">${fmtMs(state.p50TtfwMs)}</p><p class="hint">${st === 'live' ? 'This call so far' : 'This call'}</p></article>
        <article class="kpi"><p class="label">Barge-ins</p><p class="value" id="m-barge">${state.bargeIns}</p><p class="hint">Caller spoke over the bot</p></article>
        <article class="kpi"><p class="label">Silences</p><p class="value" id="m-sil">${state.silences}</p><p class="hint">Gaps over 1.5 s</p></article>
        <article class="kpi"><p class="label">Est. cost</p><p class="value" id="m-cost">${fmtMoney(state.estimatedCostUsd)}</p><p class="hint">$0 local</p></article>
      </div>
      <div class="live-grid">
        <section class="panel live-chat-panel">
          <div class="panel-hd"><h2>Transcript</h2><span class="kicker">Caller and bot</span></div>
          <div class="live-meters">${meter(state.callerLevel, 'caller')}${meter(state.botLevel, 'bot')}</div>
          <ol class="live-chat" id="live-chat" aria-live="polite">${(state.lines || []).map(bubble).join('') || '<li class="bubble muted"><p>Waiting for the first turn…</p></li>'}</ol>
        </section>
        <div class="live-side">
          ${judgePanel()}
          ${goalsPanel()}
        </div>
      </div>`;
  }

  function render() {
    root.innerHTML = state.status === 'idle' ? idleView() : activeView();
    const chat = document.getElementById('live-chat');
    if (chat) chat.scrollTop = chat.scrollHeight;
    document.getElementById('live-stop')?.addEventListener('click', async () => {
      await fetch('/api/live/stop', { method: 'POST', credentials: 'include' });
    });
    tick();
  }

  function tick() {
    const el = document.getElementById('live-timer');
    if (!el || !state.startedAt) return;
    const start = new Date(state.startedAt).getTime();
    const end = state.endedAt ? new Date(state.endedAt).getTime() : Date.now();
    el.textContent = fmtClock(end - start);
  }

  function apply(next) {
    state = next;
    render();
  }

  async function boot() {
    try {
      const res = await fetch('/api/live/state', { credentials: 'include' });
      if (res.ok) apply(await res.json());
      else render();
    } catch {
      render();
    }
    const src = new EventSource('/transcripts');
    src.addEventListener('live', (ev) => {
      try {
        apply(JSON.parse(ev.data));
      } catch { /* ignore */ }
    });
    src.addEventListener('transcript', () => {
      /* state arrives on the live event; keep the channel open */
    });
    src.onerror = () => {
      if (state.status === 'live') {
        fetch('/api/live/state', { credentials: 'include' })
          .then((r) => r.json())
          .then(apply)
          .catch(() => {});
      }
    };
    window.__liveShowError = () => {
      apply({ ...state, status: state.status === 'idle' ? 'idle' : 'disconnected' });
    };
    window.__liveApply = apply;
    timerHandle = setInterval(tick, 250);
  }

  boot();
})();
