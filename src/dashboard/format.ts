/** Display dates in the owner's zone, e.g. "10 Nov, 02:43". */
export function fmtBerlin(iso?: string | Date | null): string {
  if (iso === undefined || iso === null || iso === '') return '';
  const d = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Berlin',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const get = (t: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('day')} ${get('month')}, ${get('hour')}:${get('minute')}`;
}

export function fmtBerlinOr(iso?: string | Date | null, fallback = 'Unknown date'): string {
  return fmtBerlin(iso) || fallback;
}

export function plural(n: number, word: string, words = `${word}s`): string {
  return `${n} ${n === 1 ? word : words}`;
}

/** Signed percentage-point delta, with a typographic minus. */
export function fmtPp(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  if (Math.abs(n) < 0.05) return '0 pp';
  return `${n > 0 ? '+' : '−'}${Math.abs(n).toFixed(1)} pp`;
}

/** First `name:` value in a scenario YAML, if present. */
export function yamlName(source: string): string | undefined {
  const m = source.match(/^[ \t]*name:[ \t]*(?:["']([^"'\n]+)["']|([^#\n]+))/m);
  const v = (m?.[1] ?? m?.[2] ?? '').trim();
  return v || undefined;
}

/** Tiny pass-rate sparkline. Values are 0..1, chronological. Regression legs are marked. */
export function sparkline(values: number[], width = 128, height = 28): string {
  const pts = values.length ? values : [0];
  const step = pts.length === 1 ? width : width / (pts.length - 1);
  const xy = pts.map((v, i) => {
    const x = i * step;
    const y = height - 2 - Math.max(0, Math.min(1, v)) * (height - 4);
    return { x, y, v };
  });
  let ok = '';
  let reg = '';
  for (let i = 1; i < xy.length; i++) {
    const a = xy[i - 1]!;
    const b = xy[i]!;
    const seg = `M${a.x.toFixed(1)} ${a.y.toFixed(1)} L${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
    if (b.v + 0.05 < a.v) reg += seg;
    else ok += seg;
  }
  const last = xy.at(-1)!;
  const lastCls = xy.length > 1 && last.v + 0.05 < (xy.at(-2)?.v ?? last.v) ? 'reg' : '';
  return `<svg class="spark" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Pass rate across ${pts.length} runs, latest ${Math.round(last.v * 100)} percent">
    ${ok ? `<path d="${ok}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />` : ''}
    ${reg ? `<path class="reg" d="${reg}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />` : ''}
    <circle class="${lastCls}" cx="${last.x.toFixed(1)}" cy="${last.y.toFixed(1)}" r="2.2" fill="currentColor" />
  </svg>`;
}

export function displayPrefix(tokenOrStart?: string): string {
  const raw = (tokenOrStart ?? '').trim();
  if (!raw) return '—';
  if (raw.includes('…')) return raw;
  if (raw.length <= 10) return raw;
  return `${raw.slice(0, 12)}…`;
}
