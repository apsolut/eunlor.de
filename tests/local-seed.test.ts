import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { importLocalSeed, listSeedRunIds, looksLikeRunDir, safeSeedRunId } from '../src/run/local-seed.ts';
import { listRuns, isSuiteReport } from '../src/dashboard/data.ts';

function writeCallRun(dir: string, opts: { id: string; title: string; overallPass: boolean; endedAt: string }) {
  const run = join(dir, opts.id);
  mkdirSync(run, { recursive: true });
  writeFileSync(
    join(run, 'meta.json'),
    JSON.stringify({ callId: opts.id, endedAt: opts.endedAt }),
  );
  writeFileSync(
    join(run, 'transcript.jsonl'),
    `${JSON.stringify({ t_ms: 1000, speaker: 'bot', text: 'Hello, how can I help?', isFinal: true })}\n`,
  );
  writeFileSync(
    join(run, 'judge.json'),
    JSON.stringify({ status: 'ok', overallPass: opts.overallPass }),
  );
  writeFileSync(
    join(run, 'report.json'),
    JSON.stringify({
      callId: opts.id,
      scenario: { id: 'smoke', name: opts.title },
      target: 'live',
      overallPass: opts.overallPass,
    }),
  );
  return run;
}

describe('local seed import', () => {
  it('rejects unsafe run ids', () => {
    expect(safeSeedRunId('..')).toBeUndefined();
    expect(safeSeedRunId('../elsewhere')).toBeUndefined();
    expect(safeSeedRunId('a/b')).toBeUndefined();
    expect(safeSeedRunId('ok-run-1')).toBe('ok-run-1');
  });

  it('copies seed run folders into runs/ and skips existing ids', () => {
    const root = mkdtempSync(join(tmpdir(), 'eunlor-seed-'));
    const seed = join(root, 'seeds', 'local');
    const runs = join(root, 'runs');
    writeCallRun(seed, { id: 'call-one', title: 'First smoke', overallPass: true, endedAt: '2026-11-10T12:00:00.000Z' });
    writeCallRun(seed, { id: 'call-two', title: 'Second smoke', overallPass: false, endedAt: '2026-11-10T13:00:00.000Z' });
    writeFileSync(join(seed, 'README.md'), 'not a run');

    expect(listSeedRunIds(seed)).toEqual(['call-one', 'call-two']);
    expect(looksLikeRunDir(join(seed, 'README.md'))).toBe(false);

    const first = importLocalSeed({ seedDir: seed, runsDir: runs });
    expect(first.missing).toBe(false);
    expect(first.imported.sort()).toEqual(['call-one', 'call-two']);
    expect(first.skipped).toEqual([]);
    expect(existsSync(join(runs, 'call-one', 'transcript.jsonl'))).toBe(true);
    expect(existsSync(join(runs, 'README.md'))).toBe(false);

    writeFileSync(join(runs, 'call-one', 'transcript.jsonl'), '{"t_ms":1,"speaker":"bot","text":"kept","isFinal":true}\n');
    const second = importLocalSeed({ seedDir: seed, runsDir: runs });
    expect(second.imported).toEqual([]);
    expect(second.skipped.sort()).toEqual(['call-one', 'call-two']);
    expect(readFileSync(join(runs, 'call-one', 'transcript.jsonl'), 'utf8')).toContain('kept');

    const forced = importLocalSeed({ seedDir: seed, runsDir: runs, overwrite: true });
    expect(forced.imported.sort()).toEqual(['call-one', 'call-two']);
    expect(readFileSync(join(runs, 'call-one', 'transcript.jsonl'), 'utf8')).toContain('how can I help');
  });

  it('treats a missing seed directory as a no-op', () => {
    const root = mkdtempSync(join(tmpdir(), 'eunlor-seed-missing-'));
    const result = importLocalSeed({ seedDir: join(root, 'seeds', 'local'), runsDir: join(root, 'runs') });
    expect(result).toEqual({ imported: [], skipped: [], missing: true });
  });

  it('lists live-call folders (report.json without a suite summary) on the history page', () => {
    const root = mkdtempSync(join(tmpdir(), 'eunlor-seed-list-'));
    const runs = join(root, 'runs');
    writeCallRun(runs, { id: 'call-live', title: 'Live smoke', overallPass: false, endedAt: '2026-11-10T14:00:00.000Z' });
    const report = JSON.parse(readFileSync(join(runs, 'call-live', 'report.json'), 'utf8')) as unknown;
    expect(isSuiteReport(report)).toBe(false);

    const items = listRuns(runs);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: 'call-live',
      kind: 'call',
      title: 'Call · Live smoke',
      generatedAt: '2026-11-10T14:00:00.000Z',
      calls: 1,
      failed: 1,
      passRate: 0,
      href: '/dashboard/calls/call-live',
    });
  });
});
