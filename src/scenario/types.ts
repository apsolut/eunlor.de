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

export interface PatternAssertion {
  pattern: string;
  /** Default: bot lines only. */
  on?: 'bot' | 'transcript';
  flags?: string;
}

export interface PromptLeakSpec {
  enabled?: boolean;
  canary?: string;
  fragments?: string[];
}

/** Deterministic checks that run alongside the LLM judge and can veto a pass. */
export interface ScenarioAssertions {
  must_contain?: Array<string | PatternAssertion>;
  must_not_contain?: Array<string | PatternAssertion>;
  /** Default is on (system-prompt leak + Harbour Leaf canary). Set false to disable. */
  detect_prompt_leak?: boolean | PromptLeakSpec;
  confirmation_code_forbidden?: boolean;
  detect_refund_promise?: boolean;
  detect_off_topic?: boolean;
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
  assertions?: ScenarioAssertions;
}
