import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { load } from 'js-yaml';
import type { ScenarioSpecFile } from './types.js';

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
  };
}
