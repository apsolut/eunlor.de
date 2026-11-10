import { describe, expect, it } from 'vitest';
import { displayPrefix, fmtBerlin, fmtPp, plural, sparkline, yamlName } from '../src/dashboard/format.js';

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

  it('builds a sparkline path and marks regressions', () => {
    const svg = sparkline([0.5, 0.9, 0.6]);
    expect(svg).toMatch(/<svg/);
    expect(svg).toMatch(/class="reg"/);
    expect(sparkline([0.4, 0.7, 0.9])).not.toMatch(/class="reg"/);
  });

  it('formats typographic minus and reads a YAML name', () => {
    expect(fmtPp(-66.7)).toBe('−66.7 pp');
    expect(fmtPp(4)).toBe('+4.0 pp');
    expect(fmtPp(0)).toBe('0 pp');
    expect(yamlName('id: book\nname: Book a table\n')).toBe('Book a table');
  });
});
