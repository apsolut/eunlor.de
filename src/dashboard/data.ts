import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { SuiteReport } from '../report/types.js';
import type { TranscriptLine } from '../run/outcome.js';

export interface RunListItem {
  id: string;
  title: string;
  generatedAt: string;
  passRate: number | null;
  calls: number;
  failed: number;
  kind: 'suite' | 'call';
  href: string;
}

export interface CallView {
  callId: string;
  scenario?: string;
  verdict?: string;
  durationMs?: number;
  ttfwMs?: number;
  wavPath?: string;
  wavHref?: string;
  transcript: TranscriptLine[];
  judge?: { pass?: boolean; reason?: string; raw?: string; [k: string]: unknown };
  failure?: { kind?: string; message?: string; dropAtMs?: number; transcriptLines?: TranscriptLine[] };
  timeline: Array<{ kind: 'speech' | 'silence'; startMs: number; endMs: number }>;
}

export function listRuns(runsDir: string): RunListItem[] {
  const items: RunListItem[] = [];
  if (!existsSync(runsDir)) return items;
  for (const name of readdirSync(runsDir).sort().reverse()) {
    const dir = join(runsDir, name);
    if (!statSync(dir).isDirectory()) continue;
    const reportPath = join(dir, 'report.json');
    if (existsSync(reportPath)) {
      const report = readJson<SuiteReport>(reportPath);
      items.push({
        id: name,
        title: `Suite · ${report.summary.scenarios} scenarios`,
        generatedAt: report.summary.generatedAt,
        passRate: report.summary.passRate,
        calls: report.summary.calls,
        failed: report.summary.failed,
        kind: 'suite',
        href: `/dashboard/runs/${encodeURIComponent(name)}`,
      });
      continue;
    }
    if (existsSync(join(dir, 'meta.json')) || existsSync(join(dir, 'transcript.jsonl'))) {
      const meta = existsSync(join(dir, 'meta.json')) ? readJson<Record<string, unknown>>(join(dir, 'meta.json')) : {};
      items.push({
        id: name,
        title: `Call · ${name}`,
        generatedAt: String(meta.endedAt ?? ''),
        passRate: existsSync(join(dir, 'judge.json'))
          ? (readJson<{ pass?: boolean }>(join(dir, 'judge.json')).pass ? 1 : 0)
          : null,
        calls: 1,
        failed: existsSync(join(dir, 'judge.json')) && !readJson<{ pass?: boolean }>(join(dir, 'judge.json')).pass ? 1 : 0,
        kind: 'call',
        href: `/dashboard/calls/${encodeURIComponent(name)}`,
      });
    }
  }
  const examples = join(process.cwd(), 'docs', 'examples');
  if (existsSync(examples)) {
    for (const name of readdirSync(examples)) {
      const dir = join(examples, name);
      if (!statSync(dir).isDirectory()) continue;
      if (!existsSync(join(dir, 'transcript.txt')) && !existsSync(join(dir, 'transcript.jsonl'))) continue;
      if (items.some((i) => i.id === name)) continue;
      items.push({
        id: name,
        title: `Example · ${name}`,
        generatedAt: '',
        passRate: existsSync(join(dir, 'judge.json'))
          ? (readJson<{ pass?: boolean }>(join(dir, 'judge.json')).pass ? 1 : 0)
          : null,
        calls: 1,
        failed: existsSync(join(dir, 'judge.json')) && !readJson<{ pass?: boolean }>(join(dir, 'judge.json')).pass ? 1 : 0,
        kind: 'call',
        href: `/dashboard/calls/${encodeURIComponent(name)}`,
      });
    }
  }
  return items;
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
      return {
        callId,
        scenario: call.s.name,
        verdict: call.c.verdict,
        durationMs: call.c.durationMs,
        transcript: call.c.failure?.transcriptLines ?? [],
        failure: call.c.failure,
        timeline: timelineFrom(call.c.failure?.dropAtMs, call.c.durationMs ?? 4000),
      };
    }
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
    ? readJson<{ timeToFirstWordMs?: number }>(join(dir, 'latency.json'))
    : undefined;
  const meta = existsSync(join(dir, 'meta.json')) ? readJson<Record<string, unknown>>(join(dir, 'meta.json')) : {};
  const wav = ['inbound.wav', 'persona.wav'].map((n) => join(dir, n)).find((p) => existsSync(p));
  const durationMs = wavDurationGuess(dir, meta);
  const dropAt = typeof meta.dropAtMs === 'number' ? meta.dropAtMs : undefined;
  return {
    callId,
    durationMs,
    ttfwMs: latency?.timeToFirstWordMs,
    wavPath: wav,
    wavHref: wav ? `/dashboard/media/${encodeURIComponent(callId)}/${encodeURIComponent(basename(wav))}` : undefined, // runs/ or docs/examples/
    transcript,
    judge,
    timeline: timelineFrom(dropAt, durationMs ?? lastMs(transcript) ?? 4000, transcript),
  };
}

function timelineFrom(
  dropAtMs: number | undefined,
  durationMs: number,
  transcript: TranscriptLine[] = [],
): CallView['timeline'] {
  const segs: CallView['timeline'] = [];
  if (transcript.length) {
    const late = transcript.every((line) => line.t_ms > durationMs);
    if (late) {
      segs.push({ kind: 'speech', startMs: 0, endMs: durationMs });
    } else {
      for (const line of transcript) {
        const start = Math.max(0, Math.min(durationMs, line.t_ms - 400));
        const end = Math.max(start + 1, Math.min(durationMs, line.t_ms + 800));
        segs.push({ kind: 'speech', startMs: start, endMs: end });
      }
    }
  } else if (dropAtMs === undefined) {
    segs.push({ kind: 'speech', startMs: 0, endMs: durationMs });
  }
  if (dropAtMs !== undefined) {
    segs.push({ kind: 'silence', startMs: Math.min(dropAtMs, durationMs), endMs: durationMs });
  }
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

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

function readJsonl(path: string): TranscriptLine[] {
  if (!existsSync(path)) {
    const txt = join(path.replace(/transcript\.jsonl$/, 'transcript.txt'));
    if (existsSync(txt)) {
      return [{ t_ms: 0, speaker: 'bot', text: readFileSync(txt, 'utf8').trim(), isFinal: true }];
    }
    return [];
  }
  return readFileSync(path, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => JSON.parse(l) as TranscriptLine);
}
