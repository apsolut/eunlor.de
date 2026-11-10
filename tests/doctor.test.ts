import { describe, expect, it } from 'vitest';
import { doctorSucceeded, type DoctorRow } from '../src/cli/doctor.js';

describe('doctor exit policy', () => {
  const whisperMissing: DoctorRow[] = [
    { name: 'ffmpeg', ok: true, detail: '/usr/bin/ffmpeg' },
    { name: 'whisper.cpp', ok: false, optional: true, detail: 'missing' },
    { name: 'scenarios/', ok: true, detail: 'ok' },
  ];

  it('is ok without whisper unless --local', () => {
    expect(doctorSucceeded(whisperMissing, false)).toBe(true);
    expect(doctorSucceeded(whisperMissing, true)).toBe(false);
  });

  it('still fails on required rows', () => {
    const rows: DoctorRow[] = [
      ...whisperMissing,
      { name: 'scenarios/', ok: false, detail: 'missing' },
    ];
    expect(doctorSucceeded(rows, false)).toBe(false);
  });
});
