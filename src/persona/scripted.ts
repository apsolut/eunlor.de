import type { PersonaSpec } from '../scenario/types.js';

export function scriptedLines(persona: PersonaSpec, goal: string): string[] {
  if (persona.lines && persona.lines.length > 0) return persona.lines;
  if (persona.opening) return [persona.opening];
  return [`Hello, ${goal}`];
}
