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

/** Tiny pass-rate sparkline. Values are 0..1, chronological. */
export function sparkline(values: number[], width = 128, height = 28): string {
  const pts = values.length ? values : [0];
  const max = 1;
  const step = pts.length === 1 ? width : width / (pts.length - 1);
  const path = pts
    .map((v, i) => {
      const x = i * step;
      const y = height - 2 - Math.max(0, Math.min(max, v)) * (height - 4);
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');
  const last = pts[pts.length - 1] ?? 0;
  const lx = (pts.length - 1) * step;
  const ly = height - 2 - Math.max(0, Math.min(max, last)) * (height - 4);
  return `<svg class="spark" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Pass rate across ${pts.length} runs">
    <path d="${path}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
    <circle cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="2.2" fill="currentColor" />
  </svg>`;
}

export function displayPrefix(tokenOrStart?: string): string {
  const raw = (tokenOrStart ?? '').trim();
  if (!raw) return '—';
  if (raw.includes('…')) return raw;
  if (raw.length <= 10) return raw;
  return `${raw.slice(0, 12)}…`;
}
