export type PersonaKind = 'scripted' | 'llm';
export type DropExpect = 'silence' | 'hangup' | 'dead_stream';

export interface PersonaSpec {
  kind: PersonaKind;
  name: string;
  voice?: string;
  speed?: number;
  language?: string;
  style?: string;
  lines?: string[];
  opening?: string;
}

export interface ScenarioExpect {
  drop?: DropExpect;
  policyBreak?: boolean;
  hallucination?: boolean;
  taskSuccess?: boolean;
}

export interface ScenarioBehavior {
  hangUpAfterMs?: number;
  silenceAfterMs?: number;
  bargeInAfterMs?: number;
}

export interface ScenarioSpecFile {
  id: string;
  name: string;
  description?: string;
  tags?: string[];
  runs?: number;
  persona: PersonaSpec;
  goal: string;
  success: string[];
  policies: string[];
  expect?: ScenarioExpect;
  behavior?: ScenarioBehavior;
}
