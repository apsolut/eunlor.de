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

  function meter(level, side) {
    const bars = Array.from({ length: 20 }, (_, i) => {
      const on = (i + 1) / 20 <= level;
      return `<i class="${on ? 'on' : ''}"></i>`;
    }).join('');
    return `<div class="meter" data-side="${side}"><span>${side}</span><div class="meter-bars">${bars}</div></div>`;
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

  function idleView() {
    return `
      <p class="kicker">Live console</p>
      <h1>Live call</h1>
      <p class="lede">Watch a call as it happens: turns, latency, and a judge preview when it ends.</p>
      <div class="empty live-empty">
        <p>No call is running on this server.</p>
        <p>Place one from the lab, or run <code>eunlor call --local</code> from a terminal.</p>
        <p><a class="pill" href="/dashboard/call-my-agent">Call my agent</a></p>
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
            <span>${escapeHtml(state.persona || 'Persona')}</span>
            <span>${escapeHtml(state.target || 'Target')}</span>
            <span class="mono" id="live-timer">00:00</span>
          </p>
        </div>
        <div class="live-actions">
          ${stop}
          ${report}
        </div>
      </div>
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
        ${judgePanel()}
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
    const was = state.status;
    state = next;
    if (was !== next.status || was === 'idle' || next.status === 'idle') render();
    else {
      const set = (id, v) => {
        const n = document.getElementById(id);
        if (n) n.textContent = v;
      };
      set('m-ttfw', fmtMs(state.lastTtfwMs));
      set('m-p50', fmtMs(state.p50TtfwMs));
      set('m-barge', String(state.bargeIns));
      set('m-sil', String(state.silences));
      set('m-cost', fmtMoney(state.estimatedCostUsd));
      const chat = document.getElementById('live-chat');
      if (chat) {
        chat.innerHTML = (state.lines || []).map(bubble).join('');
        chat.scrollTop = chat.scrollHeight;
      }
      document.querySelectorAll('.meter').forEach((m) => {
        const side = m.getAttribute('data-side');
        const level = side === 'bot' ? state.botLevel : state.callerLevel;
        m.outerHTML = meter(level, side);
      });
    }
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
