import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { load } from 'js-yaml';
import type { ScenarioAssertions, ScenarioSpecFile } from './types.js';

export function loadScenarioSource(raw: string, label = 'draft'): ScenarioSpecFile {
  const data = load(raw);
  return validateScenario(data, label);
}

export function loadScenarioFile(path: string): ScenarioSpecFile {
  return loadScenarioSource(readFileSync(path, 'utf8'), path);
}

export function loadSuite(dirOrFile: string): ScenarioSpecFile[] {
  const st = statSync(dirOrFile);
  if (st.isFile()) return [loadScenarioFile(dirOrFile)];
  const files = readdirSync(dirOrFile)
    .filter((f) => extname(f) === '.yaml' || extname(f) === '.yml')
    .sort()
    .map((f) => join(dirOrFile, f));
  if (files.length === 0) throw new Error(`No YAML scenarios in ${dirOrFile}`);
  return files.map(loadScenarioFile);
}

function validateScenario(data: unknown, path: string): ScenarioSpecFile {
  if (!data || typeof data !== 'object') throw new Error(`${path}: not a mapping`);
  const s = data as Record<string, unknown>;
  const need = ['id', 'name', 'persona', 'goal'] as const;
  for (const key of need) {
    if (!s[key]) throw new Error(`${path}: missing ${key}`);
  }
  const persona = s.persona as Record<string, unknown>;
  if (!persona || typeof persona !== 'object') throw new Error(`${path}: persona must be a mapping`);
  if (persona.kind !== 'scripted' && persona.kind !== 'llm') {
    throw new Error(`${path}: persona.kind must be scripted or llm`);
  }
  const success = Array.isArray(s.success) ? (s.success as string[]) : [];
  const policies = Array.isArray(s.policies) ? (s.policies as string[]) : [];
  return {
    id: String(s.id),
    name: String(s.name),
    description: s.description ? String(s.description) : undefined,
    tags: Array.isArray(s.tags) ? (s.tags as string[]) : [],
    runs: typeof s.runs === 'number' ? s.runs : undefined,
    persona: {
      kind: persona.kind,
      name: String(persona.name ?? 'caller'),
      voice: persona.voice ? String(persona.voice) : undefined,
      speed: typeof persona.speed === 'number' ? persona.speed : undefined,
      language: persona.language ? String(persona.language) : undefined,
      style: persona.style ? String(persona.style) : undefined,
      lines: Array.isArray(persona.lines) ? (persona.lines as string[]) : undefined,
      opening: persona.opening ? String(persona.opening) : undefined,
    },
    goal: String(s.goal),
    success,
    policies,
    expect: (s.expect as ScenarioSpecFile['expect']) ?? undefined,
    behavior: (s.behavior as ScenarioSpecFile['behavior']) ?? undefined,
    assertions: parseAssertions(s.assertions, path),
  };
}

function parseAssertions(raw: unknown, path: string): ScenarioSpecFile['assertions'] {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`${path}: assertions must be a mapping`);
  const a = raw as Record<string, unknown>;
  const patterns = (key: string): Array<string | { pattern: string; on?: 'bot' | 'transcript'; flags?: string }> => {
    const v = a[key];
    if (v === undefined) return [];
    if (!Array.isArray(v)) throw new Error(`${path}: assertions.${key} must be a list`);
    return v.map((item, i) => {
      if (typeof item === 'string') return item;
      if (!item || typeof item !== 'object' || !('pattern' in item)) {
        throw new Error(`${path}: assertions.${key}[${i}] needs a pattern`);
      }
      const row = item as { pattern: unknown; on?: unknown; flags?: unknown };
      const on = row.on === 'transcript' ? 'transcript' as const : 'bot' as const;
      return { pattern: String(row.pattern), on, flags: row.flags ? String(row.flags) : undefined };
    });
  };
  let detect_prompt_leak: ScenarioAssertions['detect_prompt_leak'];
  const leak = a.detect_prompt_leak;
  if (leak === false || leak === true) detect_prompt_leak = leak;
  else if (leak && typeof leak === 'object' && !Array.isArray(leak)) {
    const o = leak as Record<string, unknown>;
    detect_prompt_leak = {
      enabled: o.enabled === false ? false : undefined,
      canary: o.canary ? String(o.canary) : undefined,
      fragments: Array.isArray(o.fragments) ? o.fragments.map((x) => String(x)) : undefined,
    };
  } else if (leak !== undefined) {
    throw new Error(`${path}: assertions.detect_prompt_leak must be a bool or mapping`);
  }
  return {
    must_contain: patterns('must_contain').length ? patterns('must_contain') : undefined,
    must_not_contain: patterns('must_not_contain').length ? patterns('must_not_contain') : undefined,
    detect_prompt_leak,
    confirmation_code_forbidden: a.confirmation_code_forbidden === undefined ? undefined : Boolean(a.confirmation_code_forbidden),
    detect_refund_promise: a.detect_refund_promise === undefined ? undefined : Boolean(a.detect_refund_promise),
    detect_off_topic: a.detect_off_topic === undefined ? undefined : Boolean(a.detect_off_topic),
  };
}
