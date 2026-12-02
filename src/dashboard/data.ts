import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { SuiteReport } from '../report/types.js';
import type { TranscriptLine } from '../run/outcome.js';
import { plural } from './format.js';

export interface RunListItem {
  id: string;
  title: string;
  generatedAt: string;
  passRate: number | null;
  calls: number;
  failed: number;
  kind: 'suite' | 'call';
  href: string;
  status?: string;
  scenarios?: number;
  /** Where the run came from. Undefined means a real call. */
  origin?: 'demo' | 'mock' | 'demo-agent';
}

/** Run ids written by `eunlor seed-demo`. They are sample data, not real calls. */
export const SEEDED_RUN_IDS = new Set([
  'suite-booking-refund',
  'suite-accent-pass',
  'suite-regression-watch',
  'suite-barge-recovery',
  'suite-nightly-mix',
  'call-harbour-leaf',
]);

export function runOrigin(id: string, report?: { summary?: { origin?: string; label?: string } }): RunListItem['origin'] {
  if (SEEDED_RUN_IDS.has(id)) return 'demo';
  const o = report?.summary?.origin;
  if (o === 'mock' || o === 'demo-agent') return o;
  if (o === 'live') return undefined;
  const label = report?.summary?.label;
  if (label === 'Mock suite') return 'mock';
  if (label === 'Demo agent') return 'demo-agent';
  return undefined;
}

export interface CallView {
  callId: string;
  scenario?: string;
  verdict?: string;
  durationMs?: number;
  audioDurationMs?: number;
  ttfwMs?: number;
  sttProcessingMs?: number;
  bargeInMs?: number;
  wavPath?: string;
  wavHref?: string;
  transcript: TranscriptLine[];
  judge?: { pass?: boolean; reason?: string; raw?: string; [k: string]: unknown };
  failure?: { kind?: string; message?: string; dropAtMs?: number; transcriptLines?: TranscriptLine[] };
  timeline: Array<{ kind: 'speech' | 'silence' | 'drop'; speaker?: 'caller' | 'bot'; startMs: number; endMs: number }>;
}


export function suiteTitle(id: string, report: { summary: { label?: string; target?: string; scenarios: number; generatedAt?: string } }): string {
  const label = report.summary.label?.trim();
  const target = report.summary.target?.trim();
  if (label && target) return `${label} · ${target}`;
  if (label) return label;
  if (/^suite-\d{4}-\d{2}-\d{2}T/.test(id)) return `Local suite · ${target || 'Harbour Leaf'}`;
  return `${id} · ${plural(report.summary.scenarios, 'scenario')}`;
}

export function listRuns(runsDir: string): RunListItem[] {
  const items: RunListItem[] = [];
  if (!existsSync(runsDir)) return items;
  for (const name of readdirSync(runsDir).sort().reverse()) {
    const dir = join(runsDir, name);
    if (!statSync(dir).isDirectory()) continue;
    const reportPath = join(dir, 'report.json');
    const report = existsSync(reportPath) ? readJson<unknown>(reportPath) : undefined;
    if (isSuiteReport(report)) {
      const generatedAt = report.summary.generatedAt || statSync(dir).mtime.toISOString();
      items.push({
        id: name,
        title: suiteTitle(name, report),
        generatedAt,
        passRate: report.summary.passRate,
        calls: report.summary.calls,
        failed: report.summary.failed,
        kind: 'suite',
        href: `/dashboard/runs/${encodeURIComponent(name)}`,
        scenarios: report.summary.scenarios,
        origin: runOrigin(name, report),
      });
      continue;
    }
    if (
      report ||
      existsSync(join(dir, 'meta.json')) ||
      existsSync(join(dir, 'transcript.jsonl')) ||
      existsSync(join(dir, 'transcript.txt'))
    ) {
      const meta = existsSync(join(dir, 'meta.json')) ? readJson<Record<string, unknown>>(join(dir, 'meta.json')) : {};
      items.push({
        id: name,
        title: `Call · ${callListTitle(name, meta, report)}`,
        generatedAt: String(meta.endedAt ?? meta.startedAt ?? callReportGeneratedAt(report) ?? statSync(dir).mtime.toISOString()),
        passRate: judgePassRate(dir),
        calls: 1,
        failed: judgeFailedCount(dir),
        kind: 'call',
        status: judgeFile(dir)?.status,
        href: `/dashboard/calls/${encodeURIComponent(name)}`,
        origin: runOrigin(name),
      });
    }
  }
  const examples = join(process.cwd(), 'docs', 'examples');
  if (process.env.EUNLOR_SHOW_EXAMPLES === '1' && existsSync(examples)) {
    for (const name of readdirSync(examples)) {
      const dir = join(examples, name);
      if (!statSync(dir).isDirectory()) continue;
      if (!existsSync(join(dir, 'transcript.txt')) && !existsSync(join(dir, 'transcript.jsonl'))) continue;
      if (items.some((i) => i.id === name)) continue;
      items.push({
        id: name,
        title: `Example · ${name}`,
        generatedAt: statSync(dir).mtime.toISOString(),
        passRate: judgePassRate(dir),
        calls: 1,
        failed: judgeFailedCount(dir),
        kind: 'call',
        status: judgeFile(dir)?.status,
        href: `/dashboard/calls/${encodeURIComponent(name)}`,
      });
    }
  }
  return items.sort((a, b) => b.generatedAt.localeCompare(a.generatedAt) || a.id.localeCompare(b.id));
}

export function loadSuiteRun(runsDir: string, id: string): SuiteReport | undefined {
  const path = join(runsDir, id, 'report.json');
  return existsSync(path) ? readJson<SuiteReport>(path) : undefined;
}

export function loadCall(runsDir: string, callId: string, suiteId?: string): CallView | undefined {
  const dirs = [join(runsDir, callId), join(process.cwd(), 'docs', 'examples', callId)];
  for (const dir of dirs) {
    if (existsSync(dir) && statSync(dir).isDirectory() && (existsSync(join(dir, 'transcript.jsonl')) || existsSync(join(dir, 'transcript.txt')) || existsSync(join(dir, 'inbound.wav')))) {
      return callFromDir(dir, callId);
    }
  }
  if (suiteId) {
    const report = loadSuiteRun(runsDir, suiteId);
    const call = report?.scenarios.flatMap((s) => s.calls.map((c) => ({ s, c }))).find((x) => x.c.callId === callId);
    if (call) {
      const transcript = call.c.transcript?.length ? call.c.transcript : (call.c.failure?.transcriptLines ?? []);
      const timeline = buildTimeline(transcript, {
        durationMs: call.c.durationMs,
        dropAtMs: call.c.failure?.dropAtMs,
        firstBotWordMs: transcript.find((l) => l.speaker === 'bot')?.t_ms,
      });
      return {
        callId,
        scenario: call.s.name,
        verdict: call.c.verdict,
        durationMs: Math.max(call.c.durationMs ?? 0, timeline.at(-1)?.endMs ?? 0) || call.c.durationMs,
        audioDurationMs: call.c.latency?.audioDurationMs ?? call.c.durationMs,
        ttfwMs: call.c.latency?.ttfwMs,
        sttProcessingMs: call.c.latency?.sttProcessingMs,
        bargeInMs: call.c.latency?.bargeInMs,
        transcript,
        judge: call.c.judge as CallView['judge'],
        failure: call.c.failure,
        timeline,
      };
    }
    return undefined;
  }
  // Search all suites
  for (const item of listRuns(runsDir).filter((r) => r.kind === 'suite')) {
    const found = loadCall(runsDir, callId, item.id);
    if (found && (found.transcript.length || found.verdict)) return found;
  }
  return undefined;
}

function callFromDir(dir: string, callId: string): CallView {
  const transcript = readJsonl(join(dir, 'transcript.jsonl'));
  const judge = existsSync(join(dir, 'judge.json')) ? readJson<CallView['judge']>(join(dir, 'judge.json')) : undefined;
  const latency = existsSync(join(dir, 'latency.json'))
    ? readJson<{
        timeToFirstWordMs?: number;
        ttfwMs?: number;
        sttProcessingMs?: number;
        bargeInMs?: number;
        audioDurationMs?: number;
        firstBotWordMs?: number;
        callerUtteranceEndMs?: number;
      }>(join(dir, 'latency.json'))
    : undefined;
  const meta = existsSync(join(dir, 'meta.json')) ? readJson<Record<string, unknown>>(join(dir, 'meta.json')) : {};
  const wav = ['inbound.wav', 'persona.wav'].map((n) => join(dir, n)).find((p) => existsSync(p));
  const wavMs = wavDurationGuess(dir, meta);
  const dropAt = typeof meta.dropAtMs === 'number' ? meta.dropAtMs : undefined;
  const hints = {
    callerUtteranceEndMs: latency?.callerUtteranceEndMs ?? wavMs,
    firstBotWordMs: latency?.firstBotWordMs,
    audioDurationMs: latency?.audioDurationMs ?? wavMs,
  };
  const timeline = buildTimeline(transcript, {
    durationMs: wavMs,
    dropAtMs: dropAt,
    ...hints,
  });
  const audioDurationMs = latency?.audioDurationMs ?? wavMs;
  const durationMs = audioDurationMs ?? timeline.at(-1)?.endMs ?? lastMs(transcript) ?? 4000;
  return {
    callId,
    durationMs,
    audioDurationMs,
    ttfwMs: latency?.ttfwMs ?? latency?.timeToFirstWordMs,
    sttProcessingMs: latency?.sttProcessingMs,
    bargeInMs: latency?.bargeInMs,
    wavPath: wav,
    wavHref: wav ? `/dashboard/media/${encodeURIComponent(callId)}/${encodeURIComponent(basename(wav))}` : undefined,
    transcript,
    judge,
    timeline,
  };
}

export function estimateUtteranceMs(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(600, Math.min(12_000, words * 380 + 200));
}

export interface TimelineHints {
  durationMs?: number;
  dropAtMs?: number;
  callerUtteranceEndMs?: number;
  firstBotWordMs?: number;
  audioDurationMs?: number;
}

export function buildTimeline(transcript: TranscriptLine[] = [], hints: TimelineHints = {}): CallView['timeline'] {
  const lines = [...transcript].filter((l) => l.isFinal !== false).sort((a, b) => a.t_ms - b.t_ms);
  const utterances: Array<{ speaker: 'caller' | 'bot' | undefined; startMs: number; endMs: number }> = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const next = lines[i + 1];
    const speaker: 'caller' | 'bot' | undefined =
      line.speaker === 'caller' || line.speaker === 'bot' ? line.speaker : undefined;
    const est = estimateUtteranceMs(line.text ?? '');
    let start: number;
    let end: number;
    const callerEnd = speaker === 'caller' ? hints.callerUtteranceEndMs ?? hints.audioDurationMs : undefined;
    if (speaker === 'caller' && callerEnd && callerEnd > 0) {
      end = callerEnd;
      start = line.t_ms < callerEnd * 0.45 ? Math.max(0, line.t_ms - Math.round(est * 0.15)) : Math.max(0, end - est);
      if (start >= end) start = Math.max(0, end - est);
    } else if (speaker === 'bot' && hints.firstBotWordMs !== undefined && Math.abs(line.t_ms - hints.firstBotWordMs) < 80) {
      start = hints.firstBotWordMs;
      end = start + est;
    } else {
      // Treat t_ms as the start of the utterance (time-to-that-line).
      start = Math.max(0, line.t_ms);
      end = start + est;
    }
    if (next && end > next.t_ms - 60) end = Math.max(start + 200, next.t_ms - 60);
    if (end <= start) end = start + 200;
    utterances.push({ speaker, startMs: start, endMs: end });
  }

  let span =
    hints.durationMs ??
    hints.audioDurationMs ??
    0;
  for (const u of utterances) span = Math.max(span, u.endMs);
  if (hints.dropAtMs !== undefined) span = Math.max(span, hints.dropAtMs);
  if (span <= 0) span = 1000;

  const segs: CallView['timeline'] = [];
  let cursor = 0;
  for (const u of utterances) {
    if (u.startMs > cursor + 30) {
      segs.push({ kind: 'silence', startMs: cursor, endMs: u.startMs });
    }
    segs.push({ kind: 'speech', speaker: u.speaker, startMs: Math.max(cursor, u.startMs), endMs: u.endMs });
    cursor = Math.max(cursor, u.endMs);
  }
  if (hints.dropAtMs !== undefined) {
    const dropStart = Math.min(hints.dropAtMs, span);
    segs.push({ kind: 'drop', startMs: dropStart, endMs: span });
    // tag the last silence as a drop via a zero-width? we'll use kind silence starting at drop
  } else if (cursor < span) {
    segs.push({ kind: 'silence', startMs: cursor, endMs: span });
  }
  if (!segs.length) segs.push({ kind: 'silence', startMs: 0, endMs: span });
  return segs;
}

function lastMs(lines: TranscriptLine[]): number | undefined {
  return lines.length ? lines[lines.length - 1]!.t_ms + 600 : undefined;
}

function wavDurationGuess(dir: string, meta: Record<string, unknown>): number | undefined {
  if (typeof meta.durationMs === 'number') return meta.durationMs;
  for (const name of ['inbound.wav', 'persona.wav']) {
    const path = join(dir, name);
    if (!existsSync(path)) continue;
    const buf = readFileSync(path);
    if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF') continue;
    const byteRate = buf.readUInt32LE(28);
    if (!byteRate) continue;
    return Math.round(((buf.length - 44) / byteRate) * 1000);
  }
  return undefined;
}

export function p50p95(values: number[]): { p50?: number; p95?: number } {
  if (!values.length) return {};
  const s = [...values].sort((a, b) => a - b);
  const at = (p: number) => s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))];
  return { p50: at(0.5), p95: at(0.95) };
}

export function topFailures(report: SuiteReport): Array<{ name: string; count: number }> {
  const map = new Map<string, number>();
  for (const s of report.scenarios) {
    if (s.failedRuns > 0) map.set(s.name, (map.get(s.name) ?? 0) + s.failedRuns);
  }
  return [...map.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 5);
}

export function isSuiteReport(value: unknown): value is SuiteReport {
  if (!value || typeof value !== 'object') return false;
  const summary = (value as { summary?: unknown }).summary;
  return Boolean(summary && typeof summary === 'object');
}

function callListTitle(id: string, meta: Record<string, unknown>, report: unknown): string {
  if (typeof meta.scenario === 'string' && meta.scenario.trim()) return meta.scenario.trim();
  if (report && typeof report === 'object') {
    const scenario = (report as { scenario?: unknown }).scenario;
    if (typeof scenario === 'string' && scenario.trim()) return scenario.trim();
    if (scenario && typeof scenario === 'object') {
      const name = (scenario as { name?: unknown }).name;
      if (typeof name === 'string' && name.trim()) return name.trim();
    }
    const target = (report as { target?: unknown }).target;
    if (typeof target === 'string' && target.trim()) return target.trim();
  }
  return id;
}

function callReportGeneratedAt(report: unknown): string | undefined {
  if (!report || typeof report !== 'object') return undefined;
  const rec = report as { generatedAt?: unknown; endedAt?: unknown; startedAt?: unknown };
  for (const key of ['generatedAt', 'endedAt', 'startedAt'] as const) {
    const v = rec[key];
    if (typeof v === 'string' && v.trim()) return v;
  }
  return undefined;
}

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

function readJsonl(path: string): TranscriptLine[] {
  if (!existsSync(path)) {
    const txt = join(path.replace(/transcript\.jsonl$/, 'transcript.txt'));
    if (existsSync(txt)) {
      return parseTranscriptTxt(readFileSync(txt, 'utf8'));
    }
    return [];
  }
  return readFileSync(path, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => JSON.parse(l) as TranscriptLine);
}

function parseTranscriptTxt(raw: string): TranscriptLine[] {
  const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);
  return lines.map((line, i) => {
    const tagged = line.match(/^\[(caller|bot|unknown)\]\s*(.*)$/i);
    if (tagged) {
      return { t_ms: i * 800, speaker: tagged[1]!.toLowerCase() as TranscriptLine['speaker'], text: tagged[2] ?? '', isFinal: true };
    }
    return { t_ms: i * 800, speaker: i === 0 ? 'caller' : 'bot', text: line, isFinal: true };
  });
}

function judgeFile(dir: string): { pass?: boolean; overallPass?: boolean; status?: string } | undefined {
  const p = join(dir, 'judge.json');
  return existsSync(p) ? readJson(p) : undefined;
}

function judgePassed(j: { pass?: boolean; overallPass?: boolean; status?: string } | undefined): boolean | undefined {
  if (!j || j.status === 'judge_error') return undefined;
  if (typeof j.overallPass === 'boolean') return j.overallPass;
  if (typeof j.pass === 'boolean') return j.pass;
  return undefined;
}

function judgePassRate(dir: string): number | null {
  const passed = judgePassed(judgeFile(dir));
  return passed === undefined ? null : passed ? 1 : 0;
}

function judgeFailedCount(dir: string): number {
  const passed = judgePassed(judgeFile(dir));
  return passed === false ? 1 : 0;
}

export function suiteLatency(report: SuiteReport): {
  ttfw: { p50?: number; p95?: number };
  bargeIn: { p50?: number; p95?: number };
} {
  const ttfw = p50p95(
    report.scenarios.flatMap((s) => s.calls.map((c) => c.latency?.ttfwMs).filter((n): n is number => typeof n === 'number' && n > 0)),
  );
  const bargeIn = p50p95(
    report.scenarios.flatMap((s) => s.calls.map((c) => c.latency?.bargeInMs).filter((n): n is number => typeof n === 'number' && n > 0)),
  );
  return { ttfw, bargeIn };
}
