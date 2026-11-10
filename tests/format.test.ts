import { describe, expect, it } from 'vitest';
import { displayPrefix, fmtBerlin, plural, sparkline } from '../src/dashboard/format.js';

describe('format', () => {
  it('renders Berlin wall time without a raw ISO string', () => {
    expect(fmtBerlin('2026-11-10T01:43:00.000Z')).toBe('10 Nov, 02:43');
    expect(fmtBerlin('')).toBe('');
  });

  it('pluralises and shortens token prefixes', () => {
    expect(plural(1, 'scenario')).toBe('1 scenario');
    expect(plural(4, 'scenario')).toBe('4 scenarios');
    expect(displayPrefix('eunlor_ziBeR9abc')).toBe('eunlor_ziBeR…');
  });

  it('builds a sparkline path', () => {
    expect(sparkline([0.5, 0.9, 0.6])).toMatch(/<svg/);
  });
});
